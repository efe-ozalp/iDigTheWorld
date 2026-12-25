"""Reads ESRI shapefiles with nothing but the standard library. Polygons and lines only."""
import struct


def records(dbf_path):
    """The attribute table, one dict per shape."""
    with open(dbf_path, 'rb') as f:
        head = f.read(32)
        count, head_size, row_size = struct.unpack('<IHH', head[4:12])
        fields = []
        while True:
            field = f.read(32)
            if field[0] == 0x0D:
                break
            fields.append((field[:11].split(b'\0')[0].decode('ascii').lower(), field[16]))
        f.seek(head_size)
        out = []
        for _ in range(count):
            row = f.read(row_size)
            at, rec = 1, {}
            for name, size in fields:
                rec[name] = row[at:at + size].decode('utf-8', 'replace').strip().strip('\0')
                at += size
            out.append(rec)
        return out


def shapes(shp_path):
    """Each shape as a list of rings (or lines); each ring is a list of (lon, lat)."""
    with open(shp_path, 'rb') as f:
        data = f.read()
    at, out = 100, []
    while at < len(data):
        size = struct.unpack('>i', data[at + 4:at + 8])[0] * 2
        body = at + 8
        kind = struct.unpack('<i', data[body:body + 4])[0]
        if kind == 0:
            out.append([])
        else:
            parts, points = struct.unpack('<ii', data[body + 36:body + 44])
            starts = list(struct.unpack(f'<{parts}i', data[body + 44:body + 44 + 4 * parts])) + [points]
            first = body + 44 + 4 * parts
            flat = struct.unpack(f'<{points * 2}d', data[first:first + 16 * points])
            out.append([list(zip(flat[2 * a:2 * b:2], flat[2 * a + 1:2 * b:2])) for a, b in zip(starts, starts[1:])])
        at = body + size
    return out


def read(folder, name):
    """Attributes and rings together, for a layer unpacked into its own folder."""
    base = f'{folder}/{name}/{name}'
    rows, rings = records(base + '.dbf'), shapes(base + '.shp')
    assert len(rows) == len(rings), f'{name}: {len(rows)} rows but {len(rings)} shapes'
    return list(zip(rows, rings))
