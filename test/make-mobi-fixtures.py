# -*- coding: utf-8 -*-
"""Build small MOBI fixtures (uncompressed, PalmDOC, HUFF/CDIC) for parser tests.

The HUFF/CDIC table here is deliberately simple: every symbol has an 8-bit
code, and dictionary entry 0 is itself compressed, so recursive expansion is
exercised.  The format layout follows the public MOBI/PalmDOC documentation.
"""
import os
import struct

ROOT = os.path.dirname(os.path.abspath(__file__))
FIX = os.path.join(ROOT, 'fixtures')
os.makedirs(FIX, exist_ok=True)

TEXT_RECORD_SIZE = 4096
HEADER_LENGTH = 264


def container(records):
    head = bytearray(78)
    head[:8] = b'sample\0\0'
    head[60:68] = b'BOOKMOBI'
    struct.pack_into('>H', head, 76, len(records))
    offset = 78 + 8 * len(records) + 2
    table = bytearray()
    for index, record in enumerate(records):
        table += struct.pack('>II', offset, index)
        offset += len(record)
    return bytes(head + table + b'\0\0' + b''.join(records))


def exth_block(title, author):
    items = [(503, title.encode('utf-8')), (100, author.encode('utf-8'))]
    entries = b''.join(struct.pack('>II', tag, 8 + len(value)) + value for tag, value in items)
    return b'EXTH' + struct.pack('>II', 12 + len(entries), len(items)) + entries


def mobi_header(text_length, text_records, compression, huff=(0, 0), trailing=False):
    palmdoc = struct.pack('>HHIHHHH', compression, 0, text_length, text_records,
                          TEXT_RECORD_SIZE, 0, 0)
    mobi = bytearray(HEADER_LENGTH)
    mobi[:4] = b'MOBI'
    struct.pack_into('>III', mobi, 4, HEADER_LENGTH, 2, 65001)
    struct.pack_into('>I', mobi, 20, 6)              # MOBI version 6
    struct.pack_into('>I', mobi, 92, 0)              # first image record
    struct.pack_into('>II', mobi, 96, *huff)         # huff record index/count
    struct.pack_into('>I', mobi, 112, 0x40)          # EXTH present
    struct.pack_into('>H', mobi, 176, 1)             # first text record
    struct.pack_into('>I', mobi, 224, 3 if trailing else 0)  # extra flags (u16 at +242)
    struct.pack_into('>II', mobi, 232, 0xFFFFFFFF, 0xFFFFFFFF)
    return palmdoc + bytes(mobi) + exth_block('山海小记 · MOBI 测试', '示例作者')


def split_records(text):
    return [text[i:i + TEXT_RECORD_SIZE] for i in range(0, len(text), TEXT_RECORD_SIZE)] or [b'']


def palmdoc_compress(chunk):
    out = bytearray()
    at = 0
    n = len(chunk)
    while at < n:
        best_len = best_dist = 0
        for distance in range(1, min(at, 2047) + 1):
            length = 0
            while length < 10 and at + length < n and chunk[at + length - distance] == chunk[at + length]:
                length += 1
            if length > best_len:
                best_len, best_dist = length, distance
        if best_len >= 3:
            out += struct.pack('>H', 0x8000 | (best_dist << 3) | (best_len - 3))
            at += best_len
        elif chunk[at] == 0x20 and at + 1 < n and 0x40 <= chunk[at + 1] < 0x80:
            out.append(chunk[at + 1] ^ 0x80)
            at += 2
        elif chunk[at] == 0 or 0x09 <= chunk[at] < 0x80:
            out.append(chunk[at])
            at += 1
        else:
            out += bytes([1, chunk[at]])
            at += 1
    return bytes(out)


NESTED = b'Ishmael'


def huff_tables():
    found_at_8_bits = 0x80 | 8 | (255 << 8)
    table1 = b''.join(struct.pack('>I', found_at_8_bits) for _ in range(256))
    huff = b'HUFF' + struct.pack('>III', 24, 24, 24 + len(table1)) + bytes(8)
    huff += table1 + bytes(32 * 8)

    nested = bytes(255 - byte for byte in NESTED)
    entries = [(nested, False)] + [(bytes([i]), True) for i in range(1, 256)]
    body_offsets, body = bytearray(), bytearray()
    for data, unpacked in entries:
        body_offsets += struct.pack('>H', 2 * len(entries) + len(body))
        body += struct.pack('>H', len(data) | (0x8000 if unpacked else 0)) + data
    cdic = b'CDIC' + struct.pack('>III', 16, len(entries), 8) + body_offsets + body
    return [huff, cdic]


def huff_compress(chunk):
    return bytes(255 - byte for byte in chunk.replace(NESTED, b'\0'))


TRAILING = b'Z\x01' + b'junk' + bytes([0x80 | 5])
TRAILING_FLAGS = 0b11


def build(text, compression=1, trailing=False, huff=False):
    text = text.encode('utf-8')
    records = split_records(text)
    huff_records = []
    if compression == 2:
        records = [palmdoc_compress(r) for r in records]
    elif compression == 17480:
        records = [huff_compress(r) for r in records]
        huff_records = huff_tables()
    if trailing:
        records = [r + TRAILING for r in records]
    header = mobi_header(len(text), len(records), compression,
                         (1 + len(records), len(huff_records)) if huff_records else (0, 0),
                         trailing)
    return container([header, *records, *huff_records])


CHAPTERS = []
for i in range(1, 5):
    CHAPTERS.append(
        f'<h1>第{i}章 MOBI 测试章节</h1>'
        f'<p>这是用 MOBI 格式保存的第{i}章。墨读会在本机解压文字，不连接任何服务器。</p>'
        '<p>“Ishmael” 这个词用来测试 HUFF/CDIC 的嵌套字典展开，它应该出现在这一段里。</p>'
        '<p>段落里还有一些标点、数字 12345 和 English words，用来检查文字编码与页面分栏。</p>'
    )
html = '<html><head><title>山海小记</title></head><body>' + '<mbp:pagebreak/>'.join(CHAPTERS) + '</body></html>'

with open(os.path.join(FIX, 'sample-mobi-uncompressed.mobi'), 'wb') as f:
    f.write(build(html, compression=1))
with open(os.path.join(FIX, 'sample-mobi-palmdoc.mobi'), 'wb') as f:
    f.write(build(html, compression=2, trailing=True))
with open(os.path.join(FIX, 'sample-mobi-huff.mobi'), 'wb') as f:
    f.write(build(html, compression=17480))
print('MOBI fixtures written:', len(html.encode('utf-8')), 'bytes of UTF-8 text')
