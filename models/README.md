Vocal separation uses **UVR-MDX-NET-Voc_FT** (MDX-Net / Ultimate Vocal Remover).

- Weights: https://github.com/TRvlvr/model_repo/releases/download/all_public_uvr_models/UVR-MDX-NET-Voc_FT.onnx
- Upstream model parameters: https://github.com/TRvlvr/application_data/blob/main/mdx_model_data/model_data.json
- Upstream project: https://github.com/Anjok07/ultimatevocalremovergui
- Download size: 66,762,490 bytes (~64 MiB). Weights stay local and are excluded from source control.
- Released file MD5: `d21dc03e4b9ef397b47231f483af6db8`.
- Verified full-file SHA-256: `534b2070fcc7df514b13ef660dc8cbb328679c2374d04354a5c42bb14ecce111`.
- UVR catalog ID (MD5 of final 10,240,000 bytes): `77d07b2667ddf05b9e3175941b4454a0`.
- Primary stem: Vocals; sample rate 44,100 Hz; FFT 7,680; hop 1,024; input `[batch, 4, 3072, 256]`.

`npm run setup:vocal` installs an isolated Python runtime's dependencies and downloads/verifies these weights. If Python is not on PATH, use `npm run setup:vocal -- --python "C:/path/to/python.exe"` with Python 3.10–3.12. The running app can use `MIDI_TOOL_VOCAL_PYTHON` to select an existing runtime containing the requirements in `scripts/vocal-requirements.txt`.

This prototype runs inference on CPU and produces a rough vocal stem for visual/listening inspection. It does not promise clean stems or classify vocal presence automatically. Audio is never uploaded. Review upstream model terms before redistributing weights.

Fast detection uses **YAMNet AudioSet**, separately from UVR. ONNX conversion: https://huggingface.co/zeropointnine/yamnet-onnx (Apache-2.0), upstream Google YAMNet. Size 16,093,603 bytes; SHA-256 `1510041dce24a2e9e84ec546807ac408ae496da6d1ed41bc3ccba649623f8e19`. `npm run setup:voice` downloads and verifies the weights. No audio is uploaded for detection. Scores are experimental voice-presence evidence, not a clean stem or calibrated vocal probability.
