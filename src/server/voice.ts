
import { z } from "zod";
import { assert, AppError } from "./errors";

export const maxAudioBytes = 3 * 1024 * 1024;
export const speechProviderAvailable = () => Boolean(process.env.SARVAM_API_KEY);

export function inspectWave(bytes: Buffer) {
  const matches = bytes.length >= 44 && bytes.toString("ascii", 0, 4) === "RIFF"
    && bytes.toString("ascii", 8, 12) === "WAVE" && bytes.readUInt32LE(4) + 8 === bytes.length;
  assert(matches, 415, "AUDIO_FORMAT", "Choose a valid PCM WAV voice note.");
  let format: { start: number; rate: number; align: number } | undefined;
  let data: { start: number; length: number } | undefined;
  let cursor = 12;
  while (cursor + 8 <= bytes.length) {
    const tag = bytes.toString("ascii", cursor, cursor + 4);
    const length = bytes.readUInt32LE(cursor + 4);
    const start = cursor + 8;
    assert(start + length + length % 2 <= bytes.length, 415, "AUDIO_FORMAT", "The WAV file is incomplete.");
    if (tag === "fmt ") {
      assert(!format && length >= 16, 415, "AUDIO_FORMAT", "The WAV format is invalid.");
      const pcm = bytes.readUInt16LE(start);
      const channels = bytes.readUInt16LE(start + 2);
      const sampleRate = bytes.readUInt32LE(start + 4);
      const rate = bytes.readUInt32LE(start + 8);
      const align = bytes.readUInt16LE(start + 12);
      const bits = bytes.readUInt16LE(start + 14);
      assert(pcm === 1 && [1, 2].includes(channels) && [8, 16, 24, 32].includes(bits) && sampleRate >= 8000 && sampleRate <= 48000 && align === channels * bits / 8 && rate === sampleRate * align, 415, "AUDIO_FORMAT", "Use mono or stereo PCM WAV at 8–48 kHz.");
      format = { start, rate, align };
    }
    if (tag === "data") {
      assert(format && !data, 415, "AUDIO_FORMAT", "Use one PCM audio section after the format header.");
      data = { start, length };
    }
    cursor = start + length + length % 2;
  }
  assert(cursor === bytes.length && format && data?.length && data.length % format.align === 0, 415, "AUDIO_FORMAT", "No complete PCM audio section was found.");
  assert(data.length / format.rate <= 30, 413, "AUDIO_DURATION", "Keep voice notes to 30 seconds or less.");
  return { formatStart: format.start, data };
}

export interface Transcriber {
  transcribe(bytes: ArrayBuffer, language: string, signal?: AbortSignal): Promise<string>;
}
const responseSchema = z.object({ transcript: z.string().trim().min(1).max(3000) });
const sarvam: Transcriber = {
  async transcribe(bytes, language, signal) {
    const apiKey = process.env.SARVAM_API_KEY;
    assert(apiKey, 503, "VOICE_UNAVAILABLE", "Voice-note transcription is unavailable. Paste or type the request instead.");
    const form = new FormData();
    form.append("file", new Blob([bytes], { type: "audio/wav" }), "clip.wav");
    form.append("model", "saaras:v4");
    form.append("mode", "codemix");
    form.append("language_code", language);
    try {
      const response = await fetch("https://api.sarvam.ai/speech-to-text", {
        method: "POST", headers: { "api-subscription-key": apiKey }, body: form,
        signal: AbortSignal.any([AbortSignal.timeout(15_000), ...(signal ? [signal] : [])]), redirect: "error",
      });
      if (!response.ok) throw new AppError(503, "VOICE_UNAVAILABLE", "The transcription service did not accept this recording. Type or paste the details.");
      const parsed = responseSchema.safeParse(await response.json());
      assert(parsed.success, 422, "VOICE_EMPTY", "No usable speech was found. Try again or type the details.");
      return parsed.data.transcript;
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(503, "VOICE_UNAVAILABLE", "Transcription could not finish. Try again or type the details.");
    }
  },
};
export async function transcribe(bytes: ArrayBuffer, language: string, provider: Transcriber = sarvam, signal?: AbortSignal) {
  assert(bytes.byteLength <= maxAudioBytes, 413, "AUDIO_SIZE", "Choose an audio file no larger than 3 MB.");
  const input = Buffer.from(bytes);
  const { formatStart, data } = inspectWave(input);
  const clean = new ArrayBuffer(44 + data.length + data.length % 2);
  const output = Buffer.from(clean);
  output.write("RIFF", 0);
  output.writeUInt32LE(output.length - 8, 4);
  output.write("WAVEfmt ", 8);
  output.writeUInt32LE(16, 16);
  input.copy(output, 20, formatStart, formatStart + 16);
  output.write("data", 36);
  output.writeUInt32LE(data.length, 40);
  input.copy(output, 44, data.start, data.start + data.length);
  signal?.throwIfAborted();
  return provider.transcribe(clean, language, signal);
}
