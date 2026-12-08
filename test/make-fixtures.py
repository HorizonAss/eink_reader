# -*- coding: utf-8 -*-
"""Generate small, copyright-free fixtures for local parser tests."""
import os
import struct
import zipfile
import zlib

ROOT = os.path.dirname(os.path.abspath(__file__))
FIX = os.path.join(ROOT, 'fixtures')
os.makedirs(FIX, exist_ok=True)

CHAPTER1 = '''<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml">
<head><title>第一章 山中来信</title></head>
<body>
  <h1>第一章 山中来信</h1>
  <p>清晨的雾还没有散，山道上只有脚踩碎石的声音。林间的邮差把一封没有署名的信塞进木屋的门缝，然后沿着原路离开了。</p>
  <p>信封上写着“给住在山里的读书人”。纸很薄，边缘被露水打湿，字迹却清楚：<strong>请在每个月的初一，把看到的第一缕光记下来。</strong></p>
  <blockquote><p>“光不会等人，但记录可以。”</p></blockquote>
  <p>屋里的人把信读完，抬头看见窗外的松针正一寸一寸亮起来。他找出那本用了很多年的笔记本，在第一页写下日期，又停住了。</p>
  <p>他想，也许应该先煮一壶水。水开之前，雾会散一些，山会露出更远的轮廓。</p>
  <ul>
    <li>记录日出的时间</li>
    <li>记录风的方向</li>
    <li>记录当时正在想的事</li>
  </ul>
  <p>这张图是多年前画下的山口位置，纸已经泛黄，线条却依然清楚：</p>
  <p><img src="../images/diagram.png" alt="山口位置示意图" /></p>
</body>
</html>'''

CHAPTER2 = '''<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml">
<head><title>第二章 海边旧事</title></head>
<body>
  <h1>第二章 海边旧事</h1>
  <p>很多年以后，山里的读书人搬到了海边。他仍然保持着在清晨记录光的习惯，只是纸上写下的内容变成了潮汐、船笛和远处灯塔熄灭的时刻。</p>
  <p>海边的邮局比山里热闹。邮差换成了骑自行车的年轻人，信封上开始出现印刷体的地址和电话号码。只有那封没有署名的信，一直夹在笔记本的最后一页。</p>
  <h2>一、潮汐表</h2>
  <p>他把潮汐表抄在墙上，用铅笔标出每天的涨落。退潮的时候，沙滩上会留下一些细小的东西：贝壳、玻璃、被水磨圆的木头，还有一次，一只完整的海星。</p>
  <h2>二、灯塔</h2>
  <p>灯塔的光每隔十二秒扫过海面一次。他数过很多遍，从一数到十二，再从头开始。数到后来，数字失去了意义，只剩下那束光本身，规律、安静，不催促任何人。</p>
  <p>有一天，他在灯塔下遇见一位老人。老人说，自己年轻时也在山里住过，也收到过一封没有署名的信。两个人没有继续追问，只一起看了一会儿海。</p>
  <hr />
  <p>傍晚，他回到屋里，把当天的记录补完。纸上写着：今日有雾，潮水退得很远，灯塔的光在雾里像一枚安静的句号。</p>
</body>
</html>'''

NCX = '''<?xml version="1.0" encoding="utf-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
  <head>
    <meta name="dtb:uid" content="urn:uuid:ink-reader-sample"/>
    <meta name="dtb:depth" content="1"/>
    <meta name="dtb:totalPageCount" content="0"/>
    <meta name="dtb:maxPageNumber" content="0"/>
  </head>
  <docTitle><text>山海小记</text></docTitle>
  <navMap>
    <navPoint id="n1" playOrder="1">
      <navLabel><text>第一章 山中来信</text></navLabel>
      <content src="text/chapter1.xhtml"/>
    </navPoint>
    <navPoint id="n2" playOrder="2">
      <navLabel><text>第二章 海边旧事</text></navLabel>
      <content src="text/chapter2.xhtml"/>
    </navPoint>
  </navMap>
</ncx>'''

OPF = '''<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" unique-identifier="bookid" version="2.0">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf">
    <dc:title>山海小记</dc:title>
    <dc:creator opf:role="aut">示例作者</dc:creator>
    <dc:language>zh-CN</dc:language>
    <dc:identifier id="bookid">urn:uuid:ink-reader-sample</dc:identifier>
  </metadata>
  <manifest>
    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
    <item id="c1" href="text/chapter1.xhtml" media-type="application/xhtml+xml"/>
    <item id="c2" href="text/chapter2.xhtml" media-type="application/xhtml+xml"/>
    <item id="img1" href="images/diagram.png" media-type="image/png"/>
  </manifest>
  <spine toc="ncx">
    <itemref idref="c1"/>
    <itemref idref="c2"/>
  </spine>
</package>'''

CONTAINER = '''<?xml version="1.0" encoding="utf-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>'''


def png_chunk(tag, data):
    return struct.pack('>I', len(data)) + tag + data + struct.pack('>I', zlib.crc32(tag + data) & 0xffffffff)


def make_png(width=360, height=220):
    rows = bytearray()
    for y in range(height):
        rows.append(0)
        for x in range(width):
            border = x < 3 or y < 3 or x >= width - 3 or y >= height - 3
            # Simple line drawing: a mountain silhouette and a sun.
            mountain = y > height * 0.55 + abs(x - width * 0.42) * 0.5
            sun = (x - width * 0.72) ** 2 + (y - height * 0.32) ** 2 < (height * 0.14) ** 2
            dark = border or mountain or sun
            rows.append(0x00 if dark else 0xFF)
    ihdr = struct.pack('>IIBBBBB', width, height, 8, 0, 0, 0, 0)
    return (b'\x89PNG\r\n\x1a\n' + png_chunk(b'IHDR', ihdr) +
            png_chunk(b'IDAT', zlib.compress(bytes(rows), 9)) + png_chunk(b'IEND', b''))


with zipfile.ZipFile(os.path.join(FIX, 'sample.epub'), 'w') as z:
    z.writestr('mimetype', 'application/epub+zip', compress_type=zipfile.ZIP_STORED)
    z.writestr('META-INF/container.xml', CONTAINER, compress_type=zipfile.ZIP_DEFLATED)
    z.writestr('OEBPS/content.opf', OPF, compress_type=zipfile.ZIP_DEFLATED)
    z.writestr('OEBPS/toc.ncx', NCX, compress_type=zipfile.ZIP_DEFLATED)
    z.writestr('OEBPS/text/chapter1.xhtml', CHAPTER1, compress_type=zipfile.ZIP_DEFLATED)
    z.writestr('OEBPS/text/chapter2.xhtml', CHAPTER2, compress_type=zipfile.ZIP_DEFLATED)
    z.writestr('OEBPS/images/diagram.png', make_png(), compress_type=zipfile.ZIP_DEFLATED)

# Simple text book with Chinese chapter headings, UTF-8 and GBK variants.
text = ['山海小记', '示例作者', '']
for i in range(1, 7):
    text.append('第%s章 山中札记之%s' % ('一二三四五六'[i - 1], i))
    text.append('')
    for p in range(12):
        text.append('这是第%d章的第%d段。清晨的光从窗纸后面透进来，屋里的人把昨夜的笔记翻到新的一页，写下今天的天气、风向和第一件想做的事。' % (i, p + 1))
        text.append('他相信，记录本身不是目的，让自己慢下来才是。墨迹在纸上停一会儿，窗外的鸟叫也停一会儿。')
        text.append('')
    text.append('')
body = '\n'.join(text)
with open(os.path.join(FIX, 'sample-utf8.txt'), 'w', encoding='utf-8') as f:
    f.write(body)
with open(os.path.join(FIX, 'sample-gbk.txt'), 'wb') as f:
    f.write(body.encode('gbk'))

print('fixtures written to', FIX)
print('epub', os.path.getsize(os.path.join(FIX, 'sample.epub')))
print('txt', os.path.getsize(os.path.join(FIX, 'sample-utf8.txt')))
