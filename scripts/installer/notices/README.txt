时屿 Windows 版 · 离线识别组件说明

运行组件和版本见 resources/offline/versions.json。各 Python 包随附的许可证保存在
offline/.media-env/Lib/site-packages 下的包目录或 .dist-info 目录中。
Python 自身的许可证见 offline/.media-env/LICENSE.txt。应用本地附带 Microsoft
Visual C++ x64 运行库，限随本应用运行。Electron 的许可证在安装目录中。

语音识别
SenseVoiceSmall，来源及作者为阿里巴巴集团 FunASR / FunAudioLLM 项目。
https://huggingface.co/FunAudioLLM/SenseVoiceSmall
使用 sherpa-onnx 的 int8 ONNX 转换版与配套词表，未改动模型内容。
https://huggingface.co/csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17
模型条款见 FunASR-Model.txt。推理组件见 https://github.com/k2-fsa/sherpa-onnx

图片识别
RapidOCR / PaddleOCR 及 OCR 模型，Apache License 2.0。
https://github.com/RapidAI/RapidOCR
https://github.com/PaddlePaddle/PaddleOCR
https://github.com/RapidAI/RapidOCRModels

音频解码
FFmpeg 作为独立程序运行，经 imageio-ffmpeg 获取 Gyan 的 Windows x64 构建。
程序未修改，许可见 FFmpeg-GPLv3.txt。运行 offline/ffmpeg.exe -version 可查配置。
项目与源码 https://ffmpeg.org/ 和 https://ffmpeg.org/releases/
二进制构建与对应代码 https://www.gyan.dev/ffmpeg/builds/
