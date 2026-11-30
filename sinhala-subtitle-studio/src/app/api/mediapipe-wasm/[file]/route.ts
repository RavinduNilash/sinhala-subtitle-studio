import { NextResponse } from 'next/server';
import { readFile } from 'fs/promises';
import path from 'path';

const ALLOWED_WASM_FILES: Record<string, string> = {
  'vision_wasm_internal.js': 'application/javascript; charset=utf-8',
  'vision_wasm_internal.wasm': 'application/wasm',
  'vision_wasm_module_internal.js': 'application/javascript; charset=utf-8',
  'vision_wasm_module_internal.wasm': 'application/wasm',
};

export async function GET(
  _request: Request,
  context: { params: Promise<{ file: string }> }
) {
  const { file } = await context.params;
  const contentType = ALLOWED_WASM_FILES[file];

  if (!contentType) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  try {
    const filePath = path.join(
      process.cwd(),
      'node_modules',
      '@mediapipe',
      'tasks-vision',
      'wasm',
      file
    );
    const data = await readFile(filePath);
    return new NextResponse(data, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'public, max-age=31536000, immutable',
      },
    });
  } catch {
    return NextResponse.json(
      { error: 'MediaPipe WASM asset unavailable' },
      { status: 404 }
    );
  }
}
