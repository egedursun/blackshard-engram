#include "audio8-tts.h"
#include "audio8-tts-tool.h"
#include "audio8-audio-io.h"
#include "audio8-platform.h"
#include "json.hpp"

#include <algorithm>
#include <charconv>
#include <chrono>
#include <cmath>
#include <filesystem>
#include <iostream>
#include <map>
#include <memory>
#include <stdexcept>
#include <string>
#include <tuple>

#ifdef _WIN32
#include <fcntl.h>
#include <io.h>
#endif

namespace {
using json = nlohmann::json;
namespace fs = std::filesystem;

int integer_argument(const std::string & value, const char * name, int minimum, int maximum) {
    int out = 0;
    const auto parsed = std::from_chars(value.data(), value.data() + value.size(), out);
    if (parsed.ec != std::errc() || parsed.ptr != value.data() + value.size() || out < minimum || out > maximum) {
        throw std::invalid_argument(std::string("Invalid ") + name);
    }
    return out;
}

void emit(const json & message) {
    std::cout << message.dump() << '\n';
    std::cout.flush();
}

std::string classify(const std::string & message) {
    if (message.find("2048-token context") != std::string::npos) return "context";
    if (message.find("frame budget") != std::string::npos) return "frame_budget";
    if (message.find("Reference") != std::string::npos || message.find("WAV") != std::string::npos) return "reference";
    return "runtime";
}

struct reference_key {
    std::string path;
    uintmax_t size;
    long long modified;
    bool operator<(const reference_key & other) const {
        return std::tie(path, size, modified) < std::tie(other.path, other.size, other.modified);
    }
};

reference_key key_for(const std::string & path) {
    const auto p = fs::u8path(path);
    const auto stamp = fs::last_write_time(p).time_since_epoch().count();
    return reference_key{path, fs::file_size(p), static_cast<long long>(stamp)};
}
}

int main(int argc, char ** argv) {
#ifdef _WIN32
    _setmode(_fileno(stdin), _O_BINARY);
    _setmode(_fileno(stdout), _O_BINARY);
#endif
    std::ios::sync_with_stdio(false);
    try {
        audio8::utf8_arguments arguments(argc, argv);
        argc = arguments.argc();
        argv = arguments.argv();
        std::map<std::string, std::string> values;
        for (int i = 1; i + 1 < argc; i += 2) values[argv[i]] = argv[i + 1];
        if (!values.count("--audio8-model-dir")) throw std::invalid_argument("--audio8-model-dir is required");
        const int threads = integer_argument(values.count("--threads") ? values["--threads"] : "4", "threads", 1, 64);
        const int gpu_layers = integer_argument(values.count("--gpu-layers") ? values["--gpu-layers"] : "0", "gpu-layers", 0, 100);
        if (gpu_layers > 0) audio8::configure_strict_cuda();

        audio8::tts_pipeline pipeline(audio8::load_runtime_bundle(fs::u8path(values["--audio8-model-dir"]), threads, gpu_layers, false));
        emit({{"event", "ready"}, {"load_ms", pipeline.load_ms()}});

        std::map<reference_key, audio8::CodecCodes> references;
        std::string line;
        while (std::getline(std::cin, line)) {
            if (!line.empty() && line.back() == '\r') line.pop_back();
            if (line.empty()) continue;
            json request;
            std::string id;
            try {
                request = json::parse(line);
                id = request.value("id", "");
                const std::string op = request.at("op");
                if (op == "shutdown") break;
                if (op == "ping") {
                    emit({{"event", "pong"}, {"id", id}});
                    continue;
                }
                if (op != "synthesize") throw std::invalid_argument("Unknown op");

                const std::string reference_path = request.at("reference_audio");
                const auto key = key_for(reference_path);
                double encode_ms = 0;
                auto found = references.find(key);
                if (found == references.end()) {
                    const auto started = std::chrono::steady_clock::now();
                    references.clear();
                    found = references.emplace(key, pipeline.encode_reference(reference_path)).first;
                    encode_ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - started).count();
                }

                audio8::tts_request tts;
                tts.text = request.at("text");
                tts.reference_text = request.at("reference_text").get<std::string>();
                tts.reference_codes = found->second;
                tts.max_frames = request.value("max_frames", 1024);
                tts.seed = request.value("seed", 0u);
                tts.sampling.do_sample = true;
                tts.sampling.validate();

                const auto response = pipeline.generate(tts);
                const std::string output = request.at("output");
                if (!response.pcm.empty()) audio8::write_wav_float32(output, response.pcm);
                float peak = 0;
                for (float sample : response.pcm) peak = std::max(peak, std::abs(sample));
                const auto & t = response.timings;
                emit({{"event", "done"},
                      {"id", id},
                      {"stop_reason", response.generation.stop_reason},
                      {"samples", response.pcm.size()},
                      {"sample_rate", 44100},
                      {"frames", response.generation.frames.size()},
                      {"prompt_tokens", response.prompt_tokens},
                      {"peak_abs", peak},
                      {"reference_encode_ms", encode_ms},
                      {"ar_ms", t.ar_ms},
                      {"codec_decode_ms", t.codec_decode_ms},
                      {"total_ms", t.total_ms}});
            } catch (const std::exception & error) {
                const std::string message = error.what();
                emit({{"event", "error"}, {"id", id}, {"kind", classify(message)}, {"message", message}});
            }
        }
        return 0;
    } catch (const std::exception & error) {
        emit({{"event", "fatal"}, {"message", error.what()}});
        return 1;
    }
}
