import base64
buf = bytearray()
for lead in range(0x81, 0xFF):
    for trail in range(0x40, 0xFF):
        if trail == 0x7F:
            continue
        try:
            ch = bytes([lead, trail]).decode('gbk')
            if len(ch) != 1:
                raise ValueError
            cp = ord(ch)
        except Exception:
            cp = 0
        buf += cp.to_bytes(2, 'little')
print(len(buf) // 2)
b64 = base64.b64encode(bytes(buf)).decode('ascii')
with open('src/gbk-table.js', 'w', encoding='utf-8') as f:
    f.write('/* GBK (CP936) two-byte mapping table, generated from Python codec. */\n')
    f.write('(function (ER) {\n')
    f.write('  ER.GBK_BASE64 = "' + b64 + '";\n')
    f.write('})(window.ER = window.ER || {});\n')
print(len(b64))
