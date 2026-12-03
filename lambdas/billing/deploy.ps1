# deploy.ps1 — Mindspace Billing Module Deploy Script
# Deploys DynamoDB tables, Lambda functions, and API Gateway routes
# Profile: mindspace | Region: eu-north-1 | Account: 630731959025

$ErrorActionPreference = "Continue"

$REGION  = "eu-north-1"
$PROFILE = "mindspace"
$ROLE_ARN = "arn:aws:iam::630731959025:role/service-role/cognito-protected-api-role-lriq7zlh"
$API_ID  = "dpjd2ziz8b"
$SCRIPT_DIR = $PSScriptRoot

Write-Host "========================================" -ForegroundColor Cyan
Write-Host " Mindspace Billing Module — Deploy" -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan

# ─── Helper Functions ──────────────────────────────────────────────────────────

function Invoke-AWS {
    param([string[]]$Args)
    $result = aws @Args 2>&1
    return $result
}

function Write-Step {
    param([string]$msg)
    Write-Host "`n>>> $msg" -ForegroundColor Yellow
}

function Write-OK {
    param([string]$msg)
    Write-Host "    [OK] $msg" -ForegroundColor Green
}

function Write-Skip {
    param([string]$msg)
    Write-Host "    [SKIP] $msg" -ForegroundColor Gray
}

function Write-Err {
    param([string]$msg)
    Write-Host "    [ERROR] $msg" -ForegroundColor Red
}

# ─── Step 1: Create DynamoDB Tables ───────────────────────────────────────────

Write-Step "Creating DynamoDB table: MindspaceWallet"
$walletResult = aws dynamodb describe-table --table-name MindspaceWallet --region $REGION --profile $PROFILE 2>&1
if ($walletResult -match "ResourceNotFoundException" -or $walletResult -match "Cannot do operations") {
    $out = aws dynamodb create-table `
        --table-name MindspaceWallet `
        --attribute-definitions AttributeName=userId,AttributeType=S `
        --key-schema AttributeName=userId,KeyType=HASH `
        --billing-mode PAY_PER_REQUEST `
        --region $REGION --profile $PROFILE 2>&1
    if ($LASTEXITCODE -eq 0) { Write-OK "MindspaceWallet created" }
    else { Write-Err "Failed to create MindspaceWallet: $out" }
} else {
    Write-Skip "MindspaceWallet already exists"
}

Write-Step "Creating DynamoDB table: MindspaceInvoices"
$invResult = aws dynamodb describe-table --table-name MindspaceInvoices --region $REGION --profile $PROFILE 2>&1
if ($invResult -match "ResourceNotFoundException" -or $invResult -match "Cannot do operations") {
    $out = aws dynamodb create-table `
        --table-name MindspaceInvoices `
        --attribute-definitions AttributeName=userId,AttributeType=S AttributeName=invoiceId,AttributeType=S `
        --key-schema AttributeName=userId,KeyType=HASH AttributeName=invoiceId,KeyType=RANGE `
        --billing-mode PAY_PER_REQUEST `
        --region $REGION --profile $PROFILE 2>&1
    if ($LASTEXITCODE -eq 0) { Write-OK "MindspaceInvoices created" }
    else { Write-Err "Failed to create MindspaceInvoices: $out" }
} else {
    Write-Skip "MindspaceInvoices already exists"
}

# ─── Step 2: Deploy Lambda Functions ──────────────────────────────────────────

$lambdas = @(
    @{ Name="MindspaceWalletBilling";       File="wallet_lambda.py";       Handler="wallet_lambda.lambda_handler" },
    @{ Name="MindspaceSubscriptionBilling"; File="subscription_lambda.py"; Handler="subscription_lambda.lambda_handler" },
    @{ Name="MindspaceInvoicesBilling";     File="invoices_lambda.py";     Handler="invoices_lambda.lambda_handler" },
    @{ Name="MindspaceRefundBilling";       File="refund_lambda.py";       Handler="refund_lambda.lambda_handler" }
)

$lambdaArns = @{}

foreach ($lambda in $lambdas) {
    Write-Step "Deploying Lambda: $($lambda.Name)"

    $srcFile  = Join-Path $SCRIPT_DIR $lambda.File
    $zipFile  = Join-Path $SCRIPT_DIR "$($lambda.Name).zip"

    # Zip the Python file (rename to lambda_function.py inside the zip for handler resolution)
    # We use the module-level handler so we keep original filenames
    if (Test-Path $zipFile) { Remove-Item $zipFile -Force }

    # Use Compress-Archive with the original filename
    Compress-Archive -Path $srcFile -DestinationPath $zipFile -Force
    if (-not (Test-Path $zipFile)) {
        Write-Err "Failed to create zip for $($lambda.Name)"
        continue
    }
    Write-OK "Zipped → $zipFile"

    # Check if Lambda already exists
    $existCheck = aws lambda get-function --function-name $lambda.Name --region $REGION --profile $PROFILE 2>&1
    if ($existCheck -match "ResourceNotFoundException") {
        # Create new Lambda
        $createOut = aws lambda create-function `
            --function-name $lambda.Name `
            --runtime python3.12 `
            --role $ROLE_ARN `
            --handler $lambda.Handler `
            --zip-file "fileb://$zipFile" `
            --timeout 30 `
            --memory-size 256 `
            --environment "Variables={REGION=$REGION}" `
            --region $REGION --profile $PROFILE 2>&1
        if ($LASTEXITCODE -eq 0) {
            $arn = ($createOut | ConvertFrom-Json).FunctionArn
            $lambdaArns[$lambda.Name] = $arn
            Write-OK "Created Lambda: $arn"
        } else {
            Write-Err "Create failed for $($lambda.Name): $createOut"
        }
    } else {
        # Update existing Lambda code
        $updateOut = aws lambda update-function-code `
            --function-name $lambda.Name `
            --zip-file "fileb://$zipFile" `
            --region $REGION --profile $PROFILE 2>&1
        if ($LASTEXITCODE -eq 0) {
            $arn = ($updateOut | ConvertFrom-Json).FunctionArn
            $lambdaArns[$lambda.Name] = $arn
            Write-OK "Updated Lambda code: $arn"
        } else {
            Write-Err "Update failed for $($lambda.Name): $updateOut"
            # Try to get existing ARN
            $fnInfo = aws lambda get-function --function-name $lambda.Name --region $REGION --profile $PROFILE 2>&1 | ConvertFrom-Json
            $lambdaArns[$lambda.Name] = $fnInfo.Configuration.FunctionArn
        }
    }

    # Clean up zip
    if (Test-Path $zipFile) { Remove-Item $zipFile -Force }
}

# Wait for Lambdas to become Active
Write-Step "Waiting 10s for Lambda functions to be ready..."
Start-Sleep -Seconds 10

# ─── Step 3: API Gateway Routes ────────────────────────────────────────────────

Write-Step "Configuring API Gateway routes (API ID: $API_ID)"

# Get root resource ID
$resourcesJson = aws apigateway get-resources --rest-api-id $API_ID --region $REGION --profile $PROFILE 2>&1
$resources = $resourcesJson | ConvertFrom-Json

function Get-ResourceId {
    param([string]$Path)
    $item = $resources.items | Where-Object { $_.path -eq $Path }
    return $item.id
}

function Create-Resource {
    param([string]$ParentId, [string]$PathPart)
    $out = aws apigateway create-resource `
        --rest-api-id $API_ID `
        --parent-id $ParentId `
        --path-part $PathPart `
        --region $REGION --profile $PROFILE 2>&1
    return ($out | ConvertFrom-Json).id
}

function Add-Method {
    param([string]$ResourceId, [string]$HttpMethod, [string]$FunctionName)

    $lambdaArn = $lambdaArns[$FunctionName]
    if (-not $lambdaArn) {
        # Try to fetch from AWS directly
        $fnInfo = aws lambda get-function --function-name $FunctionName --region $REGION --profile $PROFILE 2>&1 | ConvertFrom-Json
        $lambdaArn = $fnInfo.Configuration.FunctionArn
    }

    # Put method (no auth for now — Cognito authorizer can be attached separately)
    aws apigateway put-method `
        --rest-api-id $API_ID `
        --resource-id $ResourceId `
        --http-method $HttpMethod `
        --authorization-type NONE `
        --region $REGION --profile $PROFILE 2>&1 | Out-Null

    # Put Lambda integration
    $integrationUri = "arn:aws:apigateway:${REGION}:lambda:path/2015-03-31/functions/${lambdaArn}/invocations"
    aws apigateway put-integration `
        --rest-api-id $API_ID `
        --resource-id $ResourceId `
        --http-method $HttpMethod `
        --type AWS_PROXY `
        --integration-http-method POST `
        --uri $integrationUri `
        --region $REGION --profile $PROFILE 2>&1 | Out-Null

    # Grant API Gateway permission to invoke Lambda
    $statementId = "apigw-$FunctionName-$HttpMethod-$(Get-Random -Maximum 9999)"
    aws lambda add-permission `
        --function-name $FunctionName `
        --statement-id $statementId `
        --action lambda:InvokeFunction `
        --principal apigateway.amazonaws.com `
        --source-arn "arn:aws:execute-api:${REGION}:630731959025:${API_ID}/*/`$HttpMethod/*" `
        --region $REGION --profile $PROFILE 2>&1 | Out-Null

    Write-OK "Added $HttpMethod on resource $ResourceId → $FunctionName"
}

# ── /billing resource ───────────────────────────────────────────────────────
$rootId = (Get-ResourceId -Path "/")
if (-not $rootId) {
    $rootId = ($resources.items | Where-Object { $_.path -eq "/" }).id
}

$billingId = Get-ResourceId -Path "/billing"
if (-not $billingId) {
    Write-Host "    Creating /billing resource..."
    $billingId = Create-Resource -ParentId $rootId -PathPart "billing"
    Write-OK "/billing resource ID: $billingId"
} else {
    Write-Skip "/billing already exists (ID: $billingId)"
}

# ── /billing/wallet ─────────────────────────────────────────────────────────
$walletResId = Get-ResourceId -Path "/billing/wallet"
if (-not $walletResId) {
    $walletResId = Create-Resource -ParentId $billingId -PathPart "wallet"
    Write-OK "/billing/wallet resource ID: $walletResId"
} else {
    Write-Skip "/billing/wallet already exists (ID: $walletResId)"
}
Add-Method -ResourceId $walletResId -HttpMethod "GET"  -FunctionName "MindspaceWalletBilling"
Add-Method -ResourceId $walletResId -HttpMethod "POST" -FunctionName "MindspaceWalletBilling"
Add-Method -ResourceId $walletResId -HttpMethod "OPTIONS" -FunctionName "MindspaceWalletBilling"

# ── /billing/subscription ───────────────────────────────────────────────────
$subResId = Get-ResourceId -Path "/billing/subscription"
if (-not $subResId) {
    $subResId = Create-Resource -ParentId $billingId -PathPart "subscription"
    Write-OK "/billing/subscription resource ID: $subResId"
} else {
    Write-Skip "/billing/subscription already exists (ID: $subResId)"
}
Add-Method -ResourceId $subResId -HttpMethod "GET"  -FunctionName "MindspaceSubscriptionBilling"
Add-Method -ResourceId $subResId -HttpMethod "POST" -FunctionName "MindspaceSubscriptionBilling"
Add-Method -ResourceId $subResId -HttpMethod "OPTIONS" -FunctionName "MindspaceSubscriptionBilling"

# ── /billing/invoices ───────────────────────────────────────────────────────
$invResId = Get-ResourceId -Path "/billing/invoices"
if (-not $invResId) {
    $invResId = Create-Resource -ParentId $billingId -PathPart "invoices"
    Write-OK "/billing/invoices resource ID: $invResId"
} else {
    Write-Skip "/billing/invoices already exists (ID: $invResId)"
}
Add-Method -ResourceId $invResId -HttpMethod "GET" -FunctionName "MindspaceInvoicesBilling"
Add-Method -ResourceId $invResId -HttpMethod "OPTIONS" -FunctionName "MindspaceInvoicesBilling"

# ── /billing/refund ─────────────────────────────────────────────────────────
$refundResId = Get-ResourceId -Path "/billing/refund"
if (-not $refundResId) {
    $refundResId = Create-Resource -ParentId $billingId -PathPart "refund"
    Write-OK "/billing/refund resource ID: $refundResId"
} else {
    Write-Skip "/billing/refund already exists (ID: $refundResId)"
}
Add-Method -ResourceId $refundResId -HttpMethod "POST" -FunctionName "MindspaceRefundBilling"
Add-Method -ResourceId $refundResId -HttpMethod "OPTIONS" -FunctionName "MindspaceRefundBilling"

# ─── Step 4: Deploy API Gateway Stage ─────────────────────────────────────────

Write-Step "Deploying API Gateway to 'dev' stage..."
$deployOut = aws apigateway create-deployment `
    --rest-api-id $API_ID `
    --stage-name dev `
    --description "Billing module deployment $(Get-Date -Format 'yyyy-MM-dd HH:mm')" `
    --region $REGION --profile $PROFILE 2>&1
if ($LASTEXITCODE -eq 0) {
    Write-OK "API Gateway deployed to 'dev' stage"
} else {
    Write-Err "Deployment failed: $deployOut"
}

# ─── Summary ───────────────────────────────────────────────────────────────────

Write-Host "`n========================================" -ForegroundColor Cyan
Write-Host " Deployment Complete" -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan

Write-Host "`nLambda ARNs:" -ForegroundColor White
foreach ($kv in $lambdaArns.GetEnumerator()) {
    Write-Host "  $($kv.Key): $($kv.Value)" -ForegroundColor Gray
}

Write-Host "`nAPI Gateway Routes:" -ForegroundColor White
Write-Host "  GET  https://$API_ID.execute-api.$REGION.amazonaws.com/dev/billing/wallet"
Write-Host "  POST https://$API_ID.execute-api.$REGION.amazonaws.com/dev/billing/wallet"
Write-Host "  GET  https://$API_ID.execute-api.$REGION.amazonaws.com/dev/billing/subscription"
Write-Host "  POST https://$API_ID.execute-api.$REGION.amazonaws.com/dev/billing/subscription"
Write-Host "  GET  https://$API_ID.execute-api.$REGION.amazonaws.com/dev/billing/invoices"
Write-Host "  POST https://$API_ID.execute-api.$REGION.amazonaws.com/dev/billing/refund"

Write-Host "`nFrontend module: d:\Mindspace-QA-Project\js\billing-module.js" -ForegroundColor Green
Write-Host ""
