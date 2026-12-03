# deploy.ps1 — Mindspace Workspace Module Deployment
# Deploys all 4 Lambda functions and registers API Gateway routes
# Region: eu-north-1  Profile: mindspace  API: dpjd2ziz8b

$ErrorActionPreference = "Continue"

$REGION  = "eu-north-1"
$PROFILE = "mindspace"
$ROLE    = "arn:aws:iam::630731959025:role/service-role/cognito-protected-api-role-lriq7zlh"
$API_ID  = "dpjd2ziz8b"
$RUNTIME = "python3.12"
$STAGE   = "dev"

$ScriptDir = $PSScriptRoot

Write-Host ""
Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host " Mindspace Workspace Module — Deploy Script" -ForegroundColor Cyan
Write-Host "==========================================================" -ForegroundColor Cyan

# ─── STEP 1: Create DynamoDB tables (idempotent) ─────────────────────────────
Write-Host ""
Write-Host "[Step 1] Ensuring DynamoDB tables exist..." -ForegroundColor Yellow

$tables = @(
    @{ Name="MindspaceNoteMeta";   AttrDefs="AttributeName=userId,AttributeType=S AttributeName=noteId,AttributeType=S";     KeySchema="AttributeName=userId,KeyType=HASH AttributeName=noteId,KeyType=RANGE" },
    @{ Name="MindspaceCollections";AttrDefs="AttributeName=userId,AttributeType=S AttributeName=collectionId,AttributeType=S"; KeySchema="AttributeName=userId,KeyType=HASH AttributeName=collectionId,KeyType=RANGE" },
    @{ Name="MindspaceVersions";   AttrDefs="AttributeName=noteId,AttributeType=S AttributeName=versionId,AttributeType=S";   KeySchema="AttributeName=noteId,KeyType=HASH AttributeName=versionId,KeyType=RANGE" },
    @{ Name="MindspaceReminders";  AttrDefs="AttributeName=userId,AttributeType=S AttributeName=reminderId,AttributeType=S";  KeySchema="AttributeName=userId,KeyType=HASH AttributeName=reminderId,KeyType=RANGE" }
)

foreach ($tbl in $tables) {
    try {
        $result = aws dynamodb describe-table --table-name $tbl.Name --region $REGION --profile $PROFILE 2>&1
        if ($LASTEXITCODE -eq 0) {
            Write-Host "  [OK] Table $($tbl.Name) already exists." -ForegroundColor Green
        } else {
            Write-Host "  [CREATE] Creating table $($tbl.Name)..." -ForegroundColor DarkYellow
            aws dynamodb create-table `
                --table-name $tbl.Name `
                --attribute-definitions $tbl.AttrDefs `
                --key-schema $tbl.KeySchema `
                --billing-mode PAY_PER_REQUEST `
                --region $REGION `
                --profile $PROFILE | Out-Null
            Write-Host "  [OK] Table $($tbl.Name) created." -ForegroundColor Green
        }
    } catch {
        Write-Host "  [WARN] Could not create table $($tbl.Name): $_" -ForegroundColor DarkYellow
    }
}

# ─── STEP 2: Zip & Deploy Lambdas ────────────────────────────────────────────
Write-Host ""
Write-Host "[Step 2] Zipping and deploying Lambda functions..." -ForegroundColor Yellow

$lambdas = @(
    @{ File="note_meta_lambda.py";   Name="MindspaceNoteMeta";    Handler="note_meta_lambda.lambda_handler" },
    @{ File="collections_lambda.py"; Name="MindspaceCollections"; Handler="collections_lambda.lambda_handler" },
    @{ File="versions_lambda.py";    Name="MindspaceVersions";    Handler="versions_lambda.lambda_handler" },
    @{ File="reminders_lambda.py";   Name="MindspaceReminders";   Handler="reminders_lambda.lambda_handler" }
)

$lambdaArns = @{}

foreach ($fn in $lambdas) {
    $srcFile = Join-Path $ScriptDir $fn.File
    $zipFile = Join-Path $ScriptDir "$($fn.Name).zip"

    Write-Host ""
    Write-Host "  Deploying $($fn.Name)..." -ForegroundColor DarkCyan

    # Remove old zip if exists
    if (Test-Path $zipFile) { Remove-Item $zipFile -Force }

    # Zip the lambda file
    try {
        Compress-Archive -Path $srcFile -DestinationPath $zipFile -Force
        Write-Host "  [OK] Zipped $($fn.File) -> $zipFile" -ForegroundColor Green
    } catch {
        Write-Host "  [ERROR] Failed to zip $($fn.File): $_" -ForegroundColor Red
        continue
    }

    # Check if Lambda exists
    $existingFn = aws lambda get-function --function-name $fn.Name --region $REGION --profile $PROFILE 2>&1
    if ($LASTEXITCODE -eq 0) {
        # Update existing function code
        Write-Host "  [UPDATE] Updating existing Lambda $($fn.Name)..." -ForegroundColor DarkYellow
        $updateResult = aws lambda update-function-code `
            --function-name $fn.Name `
            --zip-file "fileb://$zipFile" `
            --region $REGION `
            --profile $PROFILE 2>&1
        if ($LASTEXITCODE -eq 0) {
            Write-Host "  [OK] Updated Lambda $($fn.Name)" -ForegroundColor Green
            # Update handler in case it changed
            aws lambda update-function-configuration `
                --function-name $fn.Name `
                --handler $fn.Handler `
                --runtime $RUNTIME `
                --region $REGION `
                --profile $PROFILE | Out-Null
        } else {
            Write-Host "  [ERROR] Update failed for $($fn.Name): $updateResult" -ForegroundColor Red
            continue
        }
    } else {
        # Create new Lambda function
        Write-Host "  [CREATE] Creating Lambda $($fn.Name)..." -ForegroundColor DarkYellow
        $createResult = aws lambda create-function `
            --function-name $fn.Name `
            --runtime $RUNTIME `
            --role $ROLE `
            --handler $fn.Handler `
            --zip-file "fileb://$zipFile" `
            --timeout 30 `
            --memory-size 256 `
            --region $REGION `
            --profile $PROFILE 2>&1
        if ($LASTEXITCODE -eq 0) {
            Write-Host "  [OK] Created Lambda $($fn.Name)" -ForegroundColor Green
        } else {
            Write-Host "  [ERROR] Creation failed for $($fn.Name): $createResult" -ForegroundColor Red
            continue
        }
    }

    # Wait a moment for Lambda to be active
    Start-Sleep -Seconds 3

    # Get the ARN
    try {
        $fnInfo = aws lambda get-function --function-name $fn.Name --region $REGION --profile $PROFILE | ConvertFrom-Json
        $arn = $fnInfo.Configuration.FunctionArn
        $lambdaArns[$fn.Name] = $arn
        Write-Host "  [ARN] $arn" -ForegroundColor Gray
    } catch {
        Write-Host "  [WARN] Could not retrieve ARN for $($fn.Name)" -ForegroundColor DarkYellow
    }
}

# ─── STEP 3: Add API Gateway routes ──────────────────────────────────────────
Write-Host ""
Write-Host "[Step 3] Configuring API Gateway routes for API $API_ID..." -ForegroundColor Yellow

# Map: endpoint path -> Lambda name, HTTP methods
$routes = @(
    @{ Path="/workspace/meta";        Lambda="MindspaceNoteMeta";    Methods=@("GET","POST","OPTIONS") },
    @{ Path="/workspace/collections"; Lambda="MindspaceCollections"; Methods=@("GET","POST","OPTIONS") },
    @{ Path="/workspace/versions";    Lambda="MindspaceVersions";    Methods=@("GET","POST","OPTIONS") },
    @{ Path="/workspace/reminders";   Lambda="MindspaceReminders";   Methods=@("GET","POST","DELETE","OPTIONS") }
)

# Get existing resources
Write-Host "  Fetching existing API resources..." -ForegroundColor Gray
$resourcesJson = aws apigateway get-resources --rest-api-id $API_ID --region $REGION --profile $PROFILE 2>&1
if ($LASTEXITCODE -ne 0) {
    Write-Host "  [ERROR] Could not fetch API resources: $resourcesJson" -ForegroundColor Red
} else {
    $resources = ($resourcesJson | ConvertFrom-Json).items

    # Find root resource id "/"
    $rootResource = $resources | Where-Object { $_.path -eq "/" } | Select-Object -First 1
    $rootId = $rootResource.id

    foreach ($route in $routes) {
        $pathParts = $route.Path.TrimStart("/").Split("/")
        $parentId = $rootId
        $currentPath = ""

        # Walk the path hierarchy, creating resources as needed
        foreach ($part in $pathParts) {
            $currentPath += "/$part"
            $existingResource = $resources | Where-Object { $_.path -eq $currentPath } | Select-Object -First 1

            if ($existingResource) {
                $parentId = $existingResource.id
                Write-Host "  [EXISTS] Resource $currentPath (id=$parentId)" -ForegroundColor DarkGray
            } else {
                Write-Host "  [CREATE] Creating resource $currentPath under $parentId..." -ForegroundColor DarkYellow
                try {
                    $newRes = aws apigateway create-resource `
                        --rest-api-id $API_ID `
                        --parent-id $parentId `
                        --path-part $part `
                        --region $REGION `
                        --profile $PROFILE | ConvertFrom-Json
                    $parentId = $newRes.id
                    # Add the new resource to our local list so sibling paths can find it
                    $resources += $newRes
                    Write-Host "  [OK] Resource $currentPath created (id=$parentId)" -ForegroundColor Green
                } catch {
                    Write-Host "  [ERROR] Failed to create resource $currentPath : $_" -ForegroundColor Red
                    break
                }
            }
        }

        $resourceId = $parentId
        $lambdaName = $route.Lambda
        $lambdaArn  = $lambdaArns[$lambdaName]

        if (-not $lambdaArn) {
            # Try to retrieve it now
            try {
                $fnInfo = aws lambda get-function --function-name $lambdaName --region $REGION --profile $PROFILE | ConvertFrom-Json
                $lambdaArn = $fnInfo.Configuration.FunctionArn
                $lambdaArns[$lambdaName] = $lambdaArn
            } catch {
                Write-Host "  [WARN] Cannot find ARN for $lambdaName — skipping route methods" -ForegroundColor DarkYellow
                continue
            }
        }

        $integrationUri = "arn:aws:apigateway:${REGION}:lambda:path/2015-03-31/functions/${lambdaArn}/invocations"
        $accountId = "630731959025"

        foreach ($httpMethod in $route.Methods) {
            Write-Host "  [METHOD] $httpMethod $($route.Path)..." -ForegroundColor DarkCyan

            # Put method (may already exist — ignore error)
            aws apigateway put-method `
                --rest-api-id $API_ID `
                --resource-id $resourceId `
                --http-method $httpMethod `
                --authorization-type "NONE" `
                --region $REGION `
                --profile $PROFILE 2>&1 | Out-Null

            # Put integration (Lambda proxy) for ALL methods including OPTIONS
            aws apigateway put-integration `
                --rest-api-id $API_ID `
                --resource-id $resourceId `
                --http-method $httpMethod `
                --type AWS_PROXY `
                --integration-http-method POST `
                --uri $integrationUri `
                --region $REGION `
                --profile $PROFILE 2>&1 | Out-Null

            $statementId = "apigw-$($API_ID)-$($lambdaName)-$($httpMethod)-$(Get-Random -Maximum 9999)".ToLower() -replace "[^a-z0-9-]", ""
            aws lambda add-permission `
                --function-name $lambdaName `
                --statement-id $statementId `
                --action lambda:InvokeFunction `
                --principal apigateway.amazonaws.com `
                --source-arn "arn:aws:execute-api:${REGION}:${accountId}:${API_ID}/*/$httpMethod$($route.Path)" `
                --region $REGION `
                --profile $PROFILE 2>&1 | Out-Null

            Write-Host "  [OK] $httpMethod $($route.Path)" -ForegroundColor Green
        }
    }

    # ─── STEP 4: Deploy the API ───────────────────────────────────────────────
    Write-Host ""
    Write-Host "[Step 4] Deploying API Gateway stage '$STAGE'..." -ForegroundColor Yellow
    $deployResult = aws apigateway create-deployment `
        --rest-api-id $API_ID `
        --stage-name $STAGE `
        --description "Workspace module deployment $(Get-Date -Format 'yyyy-MM-dd HH:mm')" `
        --region $REGION `
        --profile $PROFILE 2>&1
    if ($LASTEXITCODE -eq 0) {
        Write-Host "  [OK] API deployed to stage '$STAGE'" -ForegroundColor Green
    } else {
        Write-Host "  [ERROR] Deployment failed: $deployResult" -ForegroundColor Red
    }
}

# ─── SUMMARY ──────────────────────────────────────────────────────────────────
Write-Host ""
Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host " Deployment Summary" -ForegroundColor Cyan
Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host ""
Write-Host "Lambda ARNs:" -ForegroundColor White
foreach ($kv in $lambdaArns.GetEnumerator()) {
    Write-Host "  $($kv.Key): $($kv.Value)" -ForegroundColor Green
}
Write-Host ""
Write-Host "API Endpoints (base: https://${API_ID}.execute-api.${REGION}.amazonaws.com/${STAGE}):" -ForegroundColor White
Write-Host "  GET/POST   /workspace/meta"        -ForegroundColor Green
Write-Host "  GET/POST   /workspace/collections" -ForegroundColor Green
Write-Host "  GET/POST   /workspace/versions"    -ForegroundColor Green
Write-Host "  GET/POST/DELETE /workspace/reminders" -ForegroundColor Green
Write-Host ""
Write-Host "Done!" -ForegroundColor Cyan
