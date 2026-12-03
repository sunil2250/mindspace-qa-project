# deploy.ps1 — Mindspace Notes Productivity Module Deploy Script
$ErrorActionPreference = "Continue"

$REGION  = "eu-north-1"
$PROFILE = "mindspace"
$ROLE_ARN = "arn:aws:iam::630731959025:role/service-role/cognito-protected-api-role-lriq7zlh"
$API_ID  = "dpjd2ziz8b"
$SCRIPT_DIR = $PSScriptRoot

Write-Host "Deploying Notes Productivity Lambdas..." -ForegroundColor Cyan

$lambdas = @(
    @{ Name="MindspacePublicLinks";    File="public_links_lambda.py";    Handler="public_links_lambda.lambda_handler" },
    @{ Name="MindspacePDFAnnotations"; File="pdf_annotations_lambda.py"; Handler="pdf_annotations_lambda.lambda_handler" },
    @{ Name="MindspacePresence";       File="presence_lambda.py";       Handler="presence_lambda.lambda_handler" },
    @{ Name="MindspaceBulkExport";     File="bulk_export_lambda.py";     Handler="bulk_export_lambda.lambda_handler" }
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

Write-Host "Configuring API Gateway /notes-ext endpoints..." -ForegroundColor Cyan
$resources = (aws apigateway get-resources --rest-api-id $API_ID --region $REGION --profile $PROFILE | ConvertFrom-Json).items
$rootId = ($resources | Where-Object { $_.path -eq "/" }).id

function Get-ResId([string]$p) {
    return ($resources | Where-Object { $_.path -eq $p }).id
}

$notesExtId = Get-ResId "/notes-ext"
if (-not $notesExtId) {
    $notesExtId = (aws apigateway create-resource --rest-api-id $API_ID --parent-id $rootId --path-part "notes-ext" --region $REGION --profile $PROFILE | ConvertFrom-Json).id
}

$routes = @(
    @{ Path="public-links"; Lambda="MindspacePublicLinks";    Methods=@("GET","POST","DELETE","OPTIONS") },
    @{ Path="annotations";  Lambda="MindspacePDFAnnotations"; Methods=@("GET","POST","DELETE","OPTIONS") },
    @{ Path="presence";     Lambda="MindspacePresence";       Methods=@("GET","POST","OPTIONS") },
    @{ Path="bulk";         Lambda="MindspaceBulkExport";     Methods=@("GET","POST","OPTIONS") }
)

foreach ($r in $routes) {
    $fullPath = "/notes-ext/$($r.Path)"
    $resId = Get-ResId $fullPath
    if (-not $resId) {
        $resId = (aws apigateway create-resource --rest-api-id $API_ID --parent-id $notesExtId --path-part $r.Path --region $REGION --profile $PROFILE | ConvertFrom-Json).id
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
Write-Host "Notes productivity module deployed successfully!" -ForegroundColor Green
