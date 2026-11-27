# Sinhala Subtitle Studio

Web-based video subtitle editor specialized in crisp, animated **Sinhala subtitles** for short-form social reels (`9:16`, `4:5`) and widescreen (`16:9`) videos. Built with **Next.js (App Router)**, **TypeScript**, **Tailwind CSS**, **Remotion**, **WebCodecs + `mp4-muxer`**, and **Google Gemini API**.

## Features
- **Auto Sinhala Transcription on Video Upload:** Browser extracts a compact 16 kHz mono audio track and transcribes spoken Sinhala via Google Gemini (`GEMINI_API_KEY`) or OpenAI Whisper (`OPENAI_API_KEY`) fallback.
- **Whole-Word Sinhala Rendering:** Animates strictly at the word (`WordToken`) level so Sinhala vowel signs (**පිල්ලම්**), conjuncts (**බැඳි අකුරු**), **රේඵය**, and **යංශය** never break.
- **8 Bundled Local Sinhala Fonts:** Noto Sans Sinhala, Noto Serif Sinhala, Gemunu Libre, Abhaya Libre, Yaldevi, Stick No Bills, Maname, and BhuTuka Expanded One.
- **8 Animation Presets & 6 One-Click Templates:** Pop, Karaoke, Word Pill, Bounce, Neon Glow, Slide Up, Typewriter, and Wave.
- **Bulk & Fine Styling Controls:** Select All / multi-select live editing, Words / Line separation levels (`1`, `2`, `3`, `5`, `8`), Word / Letter / Line spacing controls, outline thickness, caption box backdrop, alignment, and live phonetic Singlish-to-Sinhala typing.
- **Direct MP4 Video Export:** Burn-in H.264 `.mp4` + original audio export right in the browser (1080p / 720p), plus `.SRT` import/export, `.JSON` project download, and optional Firestore save/load.

## Quick Start

```bash
cd sinhala-subtitle-studio
npm install
cp .env.local.example .env.local
# Add your GEMINI_API_KEY (or OPENAI_API_KEY) to .env.local
npm run dev
```

Open `http://localhost:3000`.

## Environment Variables (`.env.local`)
All keys are optional (the editor degrades gracefully with local sample fallbacks when unset):
- `GEMINI_API_KEY` — enables automatic Sinhala video transcription via Gemini
- `OPENAI_API_KEY` — optional Whisper fallback for transcription
- `NEXT_PUBLIC_FIREBASE_*` — optional Firestore project save/load
