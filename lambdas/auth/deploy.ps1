# deploy.ps1 — Mindspace Auth & Security Module Deploy Script
$ErrorActionPreference = "Continue"

$REGION  = "eu-north-1"
$PROFILE = "mindspace"
$ROLE_ARN = "arn:aws:iam::630731959025:role/service-role/cognito-protected-api-role-lriq7zlh"
$API_ID  = "dpjd2ziz8b"
$SCRIPT_DIR = $PSScriptRoot
$COGNITO_CLIENT_ID = "6561n1b0e19h5ovth7u61toiim"
$COGNITO_USER_POOL_ID = "eu-north-1_x35ZWJnUh"

Write-Host "Deploying Auth & Security Lambdas..." -ForegroundColor Cyan

$lambdas = @(
    @{ Name="MindspaceForgotPassword"; File="forgot_password_lambda.py"; Handler="forgot_password_lambda.lambda_handler" },
    @{ Name="MindspaceChangePassword"; File="change_password_lambda.py"; Handler="change_password_lambda.lambda_handler" },
    @{ Name="MindspaceMFA";            File="mfa_lambda.py";            Handler="mfa_lambda.lambda_handler" },
    @{ Name="MindspaceSessions";       File="sessions_lambda.py";       Handler="sessions_lambda.lambda_handler" },
    @{ Name="MindspaceLoginHistory";   File="login_history_lambda.py";   Handler="login_history_lambda.lambda_handler" },
    @{ Name="MindspaceAccountMgmt";    File="account_lambda.py";        Handler="account_lambda.lambda_handler" }
)

$lambdaArns = @{}

foreach ($lambda in $lambdas) {
    $srcFile = Join-Path $SCRIPT_DIR $lambda.File
    $zipFile = Join-Path $SCRIPT_DIR "$($lambda.Name).zip"
    if (Test-Path $zipFile) { Remove-Item $zipFile -Force }
    Compress-Archive -Path $srcFile -DestinationPath $zipFile -Force

    $existCheck = aws lambda get-function --function-name $lambda.Name --region $REGION --profile $PROFILE 2>&1
    if ($existCheck -match "ResourceNotFoundException") {
        $createOut = aws lambda create-function `
            --function-name $lambda.Name `
            --runtime python3.12 `
            --role $ROLE_ARN `
            --handler $lambda.Handler `
            --zip-file "fileb://$zipFile" `
            --timeout 30 `
            --memory-size 256 `
            --environment "Variables={COGNITO_CLIENT_ID=$COGNITO_CLIENT_ID,COGNITO_USER_POOL_ID=$COGNITO_USER_POOL_ID}" `
            --region $REGION --profile $PROFILE 2>&1
        $arn = ($createOut | ConvertFrom-Json).FunctionArn
        $lambdaArns[$lambda.Name] = $arn
        Write-Host "Created $($lambda.Name): $arn" -ForegroundColor Green
    } else {
        $updateOut = aws lambda update-function-code `
            --function-name $lambda.Name `
            --zip-file "fileb://$zipFile" `
            --region $REGION --profile $PROFILE 2>&1
        $arn = ($updateOut | ConvertFrom-Json).FunctionArn
        $lambdaArns[$lambda.Name] = $arn
        Write-Host "Updated $($lambda.Name): $arn" -ForegroundColor Green
    }
    if (Test-Path $zipFile) { Remove-Item $zipFile -Force }
}

Write-Host "Configuring API Gateway /security endpoints..." -ForegroundColor Cyan
$resources = (aws apigateway get-resources --rest-api-id $API_ID --region $REGION --profile $PROFILE | ConvertFrom-Json).items
$rootId = ($resources | Where-Object { $_.path -eq "/" }).id

function Get-ResId([string]$p) {
    return ($resources | Where-Object { $_.path -eq $p }).id
}

$secId = Get-ResId "/security"
if (-not $secId) {
    $secId = (aws apigateway create-resource --rest-api-id $API_ID --parent-id $rootId --path-part "security" --region $REGION --profile $PROFILE | ConvertFrom-Json).id
}

$routes = @(
    @{ Path="forgot-password"; Lambda="MindspaceForgotPassword"; Methods=@("POST","OPTIONS") },
    @{ Path="change-password"; Lambda="MindspaceChangePassword"; Methods=@("POST","OPTIONS") },
    @{ Path="mfa";             Lambda="MindspaceMFA";            Methods=@("GET","POST","OPTIONS") },
    @{ Path="sessions";        Lambda="MindspaceSessions";       Methods=@("GET","POST","OPTIONS") },
    @{ Path="login-history";   Lambda="MindspaceLoginHistory";   Methods=@("GET","OPTIONS") },
    @{ Path="account";         Lambda="MindspaceAccountMgmt";    Methods=@("POST","OPTIONS") }
)

foreach ($r in $routes) {
    $fullPath = "/security/$($r.Path)"
    $resId = Get-ResId $fullPath
    if (-not $resId) {
        $resId = (aws apigateway create-resource --rest-api-id $API_ID --parent-id $secId --path-part $r.Path --region $REGION --profile $PROFILE | ConvertFrom-Json).id
    }
    $lambdaArn = $lambdaArns[$r.Lambda]
    if (-not $lambdaArn) {
        $lambdaArn = (aws lambda get-function --function-name $r.Lambda --region $REGION --profile $PROFILE | ConvertFrom-Json).Configuration.FunctionArn
    }

    foreach ($m in $r.Methods) {
        aws apigateway put-method --rest-api-id $API_ID --resource-id $resId --http-method $m --authorization-type NONE --region $REGION --profile $PROFILE 2>&1 | Out-Null
        $uri = "arn:aws:apigateway:${REGION}:lambda:path/2015-03-31/functions/${lambdaArn}/invocations"
        aws apigateway put-integration --rest-api-id $API_ID --resource-id $resId --http-method $m --type AWS_PROXY --integration-http-method POST --uri $uri --region $REGION --profile $PROFILE 2>&1 | Out-Null
        
        $stmt = "apigw-$($r.Lambda)-$m-$(Get-Random -Maximum 9999)"
        aws lambda add-permission --function-name $r.Lambda --statement-id $stmt --action lambda:InvokeFunction --principal apigateway.amazonaws.com --source-arn "arn:aws:execute-api:${REGION}:630731959025:${API_ID}/*/$m/*" --region $REGION --profile $PROFILE 2>&1 | Out-Null
    }
}

aws apigateway create-deployment --rest-api-id $API_ID --stage-name dev --region $REGION --profile $PROFILE 2>&1 | Out-Null
Write-Host "Auth & Security module deployed successfully!" -ForegroundColor Green
