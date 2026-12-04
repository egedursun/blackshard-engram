import pathlib
import sys

root = pathlib.Path(sys.argv[1])
worker_dir = pathlib.Path(sys.argv[2]).resolve()
tools = root / "tools" / "audio8"

header = tools / "audio8-tts.h"
text = header.read_text(encoding="utf-8")
if "encode_reference" not in text:
    text = text.replace(
        "    double load_ms() const;\n",
        "    double load_ms() const;\n    CodecCodes encode_reference(const std::string & path);\n",
        1,
    )
    header.write_text(text, encoding="utf-8")

source = tools / "audio8-tts.cpp"
text = source.read_text(encoding="utf-8")
if "tts_pipeline::encode_reference" not in text:
    marker = "double tts_pipeline::load_ms() const { return impl_->loading_ms; }\n"
    addition = (
        "CodecCodes tts_pipeline::encode_reference(const std::string & path) {\n"
        "    std::lock_guard<std::mutex> lock(impl_->mutex);\n"
        "    auto audio=read_audio(path);\n"
        "    require(!audio.samples.empty() && audio.samples.size()<=4194304,\"Reference audio length must be in [1,4194304]\");\n"
        "    return impl_->codec.encode(audio.samples.data(),int(audio.samples.size()));\n"
        "}\n"
    )
    if marker not in text:
        raise SystemExit("audio8-tts.cpp layout changed; cannot add encode_reference")
    text = text.replace(marker, marker + addition, 1)
    source.write_text(text, encoding="utf-8")

cmake = tools / "CMakeLists.txt"
text = cmake.read_text(encoding="utf-8")
if "audio8-worker" not in text:
    worker = (worker_dir / "audio8-worker.cpp").as_posix()
    text += (
        "\nadd_executable(audio8-worker \"" + worker + "\")\n"
        "target_link_libraries(audio8-worker PRIVATE audio8_tts)\n"
        "target_include_directories(audio8-worker PRIVATE \"${CMAKE_CURRENT_SOURCE_DIR}\" \"${PROJECT_SOURCE_DIR}/vendor/nlohmann\")\n"
        "target_compile_features(audio8-worker PRIVATE cxx_std_17)\n"
        "set_target_properties(audio8-worker PROPERTIES RUNTIME_OUTPUT_DIRECTORY \"${CMAKE_BINARY_DIR}/bin\")\n"
    )
    cmake.write_text(text, encoding="utf-8")
print("audio8-worker integrated")
