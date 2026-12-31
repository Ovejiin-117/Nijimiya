# Instala lo que Nijimiya necesita en %USERPROFILE%\.traductor-manga (unos 6 GB). Se puede repetir sin riesgo.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$base = Join-Path $env:USERPROFILE '.traductor-manga'
$modelos = Join-Path $base 'models'
New-Item -ItemType Directory -Force $modelos, "$modelos\manga-ocr", "$base\llama", "$base\dl" | Out-Null

function Update-Ruta { $env:Path = [Environment]::GetEnvironmentVariable('Path','User') + ';' + [Environment]::GetEnvironmentVariable('Path','Machine') }
function Get-Archivo($destino, $url, $sha) {
    $ruta = Join-Path $base $destino
    if (Test-Path $ruta) {
        if (-not $sha -or (Get-FileHash $ruta -Algorithm SHA256).Hash -eq $sha) { Write-Host "  listo   $destino"; return }
    }
    Write-Host "  bajando $destino"
    & curl.exe -L --fail --retry 5 -C - --progress-bar -o "$ruta.parte" $url
    if ($LASTEXITCODE -ne 0) { throw "No se pudo descargar $destino. Revisa tu internet y vuelve a ejecutar instalar.bat." }
    if ($sha -and (Get-FileHash "$ruta.parte" -Algorithm SHA256).Hash -ne $sha) { Remove-Item "$ruta.parte"; throw "$destino llego danado. Vuelve a ejecutar instalar.bat." }
    Move-Item -Force "$ruta.parte" $ruta
}

Write-Host '1/3 Python'
Update-Ruta
if (-not (Get-Command uv -ErrorAction SilentlyContinue)) {
    winget install --id astral-sh.uv -e --source winget --accept-source-agreements --accept-package-agreements
    Update-Ruta
}
$env:UV_PYTHON_INSTALL_DIR = "$base\python"; $env:UV_CACHE_DIR = "$base\uv-cache"
if (-not (Test-Path "$base\venv\Scripts\python.exe")) { uv venv --python 3.12.16 --managed-python "$base\venv"; if ($LASTEXITCODE -ne 0) { throw 'No se pudo preparar Python.' } }
uv pip install --python "$base\venv\Scripts\python.exe" -r (Join-Path $PSScriptRoot 'requirements.txt'); if ($LASTEXITCODE -ne 0) { throw 'No se pudieron instalar las librerias.' }

Write-Host '2/3 Motor de traduccion'
if (-not (Test-Path "$base\llama\llama-server.exe")) {
    Get-Archivo 'dl\llama-vulkan.zip' 'https://github.com/ggml-org/llama.cpp/releases/download/b13710/llama-b13710-bin-win-vulkan-x64.zip' '0fc304dd213c509effb10065311497023d1e708f69e0a7aee3a666812d4fd0e4'
    Expand-Archive -Force "$base\dl\llama-vulkan.zip" "$base\llama"
}

Write-Host '3/3 Modelos'
$h = 'https://huggingface.co'
Get-Archivo 'models\bubble-text-detector.onnx' "$h/ogkalu/comic-text-and-bubble-detector/resolve/main/detector.onnx" '065744e91c0594ad8663aa8b870ce3fb27222942eded5a3cc388ce23421bd195'
Get-Archivo 'models\comic-text-detector.onnx' "$h/mayocream/comic-text-detector-onnx/resolve/main/comic-text-detector.onnx" '1a86ace74961413cbd650002e7bb4dcec4980ffa21b2f19b86933372071d718f'
Get-Archivo 'models\bubble-seg.onnx' "$h/mednasserallah/manga109-segmentation-bubble-onnx/resolve/main/manga109_segmentation_bubble_1024.onnx" '593cae61f4c9ffc773fee34d55c28069390d19415c24dc04600f983311618ea3'
Get-Archivo 'models\lama-manga.onnx' "$h/ogkalu/lama-manga-onnx-dynamic/resolve/main/lama-manga-dynamic.onnx" 'de31ffa5ba26916b8ea35319f6c12151ff9654d4261bccf0583a69bb095315f9'
Get-Archivo 'models\ppocr-rec.onnx' "$h/PaddlePaddle/PP-OCRv6_medium_rec_onnx/resolve/main/inference.onnx" '9c09abf0957f7968c7586464b7397b84ad2387a0497a351af40e9acc71b673ba'
Get-Archivo 'models\ppocr-rec.yml' "$h/PaddlePaddle/PP-OCRv6_medium_rec_onnx/resolve/main/inference.yml" '991b700facf5b50a7de193468207d5f4255b538dde0d312ae3b7c7a9b6873129'
Get-Archivo 'models\manga-ocr\encoder_model.onnx' "$h/l0wgear/manga-ocr-2025-onnx/resolve/main/encoder_model.onnx" 'f87668ae0f62d6f032dac6b213e8c0fea84cd15895ac8cab624cc9a2f49d4a27'
Get-Archivo 'models\manga-ocr\decoder_model.onnx' "$h/l0wgear/manga-ocr-2025-onnx/resolve/main/decoder_model.onnx" '6b1fb216d542c4b2a4fa5b9d7ae3522081eb85fb959d2cecd28055af956a8a5e'
Get-Archivo 'models\manga-ocr\vocab.txt' "$h/l0wgear/manga-ocr-2025-onnx/resolve/main/vocab.txt" '344fbb6b8bf18c57839e924e2c9365434697e0227fac00b88bb4899b78aa594d'
Get-Archivo 'models\Hy-MT3-7B-Q4_K_M.gguf' "$h/tencent/Hy-MT3-7B-GGUF/resolve/main/Hy-MT3-7B-Q4_K_M.gguf" 'e08a5098918c6615e1a84fbe714637237bfdc832e17761bdde4bb65878eb17c9'
Write-Host "`nTodo listo. Abre Nijimiya con iniciar.bat."
