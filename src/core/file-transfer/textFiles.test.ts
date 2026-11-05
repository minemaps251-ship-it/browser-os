import { describe, expect, it } from 'vitest'
import { decodeTextUpload, validateTextUpload } from './textFiles'
import { VFS_LIMITS } from '../filesystem/policy'
const encode = (text: string) => new TextEncoder().encode(text).buffer

describe('host text files', () => {
  it.each(['notes.txt', 'README.md', 'app.js', 'types.ts', 'data.JSON'])(
    'accepts supported text filename %s',
    (name) => {
      expect(validateTextUpload(name, 0).ok).toBe(true)
    },
  )
  it('normalizes names and rejects paths, unknown formats and excessive bytes', () => {
    expect(validateTextUpload('cafe\u0301.txt', 0)).toEqual({
      ok: true,
      value: 'café.txt',
    })
    for (const name of [
      '',
      '../a.txt',
      'a/b.txt',
      'a.png',
      'file.exe',
      'file',
      'bad\0.txt',
    ])
      expect(validateTextUpload(name, 1).ok).toBe(false)
    expect(validateTextUpload('a.txt', VFS_LIMITS.maxFileBytes).ok).toBe(true)
    for (const size of [-1, 0.1, NaN, VFS_LIMITS.maxFileBytes + 1])
      expect(validateTextUpload('a.txt', size).ok).toBe(false)
  })
  it.each(['', 'Привет 🌍\r\nline\rfinal\n', '\ufeffBOM\r\n', 'tabs\there\n'])(
    'preserves all UTF-8 bytes including BOM and line endings',
    (text) => {
      const result = decodeTextUpload('data.txt', encode(text))
      expect(result).toEqual({
        ok: true,
        value: { kind: 'text', encoding: 'utf-8', text },
      })
      if (result.ok)
        expect(new TextEncoder().encode(result.value.text)).toEqual(
          new Uint8Array(encode(text)),
        )
    },
  )
  it.each(
    [
      [0xff],
      [0xc0, 0xaf],
      [0xe2, 0x82],
      [0xed, 0xa0, 0x80],
      [0x61, 0, 0x62],
      [1, 2, 3],
      [0xff, 0xfe, 0x61, 0],
    ].map((values) => ({ values })),
  )(
    'rejects malformed UTF-8 and disguised binary data $values',
    ({ values }) => {
      expect(
        decodeTextUpload('disguised.txt', new Uint8Array(values).buffer).ok,
      ).toBe(false)
    },
  )
  it('checks actual buffer length even if host metadata was smaller', () => {
    expect(
      decodeTextUpload('a.txt', new ArrayBuffer(VFS_LIMITS.maxFileBytes + 1)),
    ).toMatchObject({ ok: false, error: { code: 'TOO_LARGE' } })
  })
})
