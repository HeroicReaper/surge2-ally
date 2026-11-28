const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = process.env.SURGE2_COMPANION_BASE_ARCHIVES ||
    path.join(__dirname, '3656a6c8-2e41-462d-a5cb-e1e0dc5e0d88');
const index = fs.readFileSync(path.join(source, 'data_bin.toc'));
const archive = fs.readFileSync(path.join(source, 'data_bin_0.dat'));
const checksum = bytes => bytes.reduce((value, byte) => (Math.imul(value, 65599) + byte) >>> 0, 0);
assert.equal(checksum(index.subarray(24)), index.readUInt32LE(4));

function readRecord(name, toc = index, data = archive) {
    const positions = [];
    for (let offset = toc.indexOf(name); offset >= 0; offset = toc.indexOf(name, offset + 1)) {
        if (offset >= 16 && toc.readUInt32BE(offset - 4) === 0x80000000 + name.length) positions.push(offset);
    }
    assert.equal(positions.length, 1, name);
    const [position] = positions;
    assert.equal(toc.readUInt32BE(position - 4) & 0x7fffffff, name.length);
    const record = position + ((name.length + 3) & ~3);
    const offset = Number(toc.readBigUInt64BE(record));
    const frame = data.subarray(offset, offset + toc.readUInt32BE(record + 8));
    assert.equal(checksum(frame), toc.readUInt32BE(record + 16));
    return { record, frame, size: toc.readUInt32BE(record + 12) };
}

function unpack(frame, size) {
    assert.equal(frame.readUInt32LE(0), 0x184d2204);
    const flags = frame[4];
    const output = Buffer.alloc(size);
    let cursor = 7 + (flags & 8 ? 8 : 0) + (flags & 1 ? 4 : 0);
    let written = 0;
    function length(initial) {
        let result = initial;
        if (initial === 15) {
            let extra;
            do {
                extra = frame[cursor++];
                result += extra;
            } while (extra === 255);
        }
        return result;
    }
    for (let header; (header = frame.readUInt32LE(cursor)) !== 0;) {
        cursor += 4;
        const end = cursor + (header & 0x7fffffff);
        if (header >>> 31) {
            written += frame.copy(output, written, cursor, end);
            cursor = end;
        } else {
            while (cursor < end) {
                const token = frame[cursor++];
                const literalCount = length(token >>> 4);
                written += frame.copy(output, written, cursor, cursor + literalCount);
                cursor += literalCount;
                if (cursor === end) break;
                const distance = frame.readUInt16LE(cursor);
                cursor += 2;
                const matchCount = length(token & 15) + 4;
                assert.ok(distance > 0 && distance <= written && written + matchCount <= size);
                for (let i = 0; i < matchCount; i++, written++) output[written] = output[written - distance];
            }
        }
        assert.equal(cursor, end);
        if (flags & 16) cursor += 4;
    }
    assert.equal(written, size);
    return output;
}

function resource(name) {
    const { record, frame, size } = readRecord(name);
    const payload = unpack(frame, size);
    assert.equal(checksum(payload), index.readUInt32BE(record + 20));
    return payload;
}

function descriptorChecksum(descriptor) {
    const rotate = (value, bits) => (value << bits) | (value >>> (32 - bits));
    let value = 0x165667b1 + descriptor.length;
    for (const byte of descriptor) {
        value = Math.imul(rotate(value + Math.imul(byte, 0x165667b1), 11), 0x9e3779b1);
    }
    value = Math.imul(value ^ (value >>> 15), 0x85ebca77);
    value = Math.imul(value ^ (value >>> 13), 0xc2b2ae3d);
    return ((value ^ (value >>> 16)) >>> 8) & 0xff;
}

function packRaw(payload) {
    const blockSize = 256 * 1024;
    const header = Buffer.from([0x04, 0x22, 0x4d, 0x18, 0x60, 0x50, 0]);
    header[6] = descriptorChecksum(header.subarray(4, 6));
    const chunks = [header];
    for (let start = 0; start < payload.length; start += blockSize) {
        const block = payload.subarray(start, start + blockSize);
        const length = Buffer.alloc(4);
        length.writeUInt32LE(0x80000000 + block.length);
        chunks.push(length, block);
    }
    chunks.push(Buffer.alloc(4));
    return Buffer.concat(chunks);
}

function writeReplacement(name, payload, output, baseFolder) {
    writeReplacements([[name, payload]], output, baseFolder);
}

function writeReplacements(replacements, output, baseFolder) {
    const baseIndex = baseFolder ? fs.readFileSync(path.join(baseFolder, 'data_bin.toc')) : index;
    const baseArchive = baseFolder ? fs.readFileSync(path.join(baseFolder, 'data_bin_0.dat')) : archive;
    assert.equal(checksum(baseIndex.subarray(24)), baseIndex.readUInt32LE(4));
    const updatedIndex = Buffer.from(baseIndex);
    const chunks = [baseArchive];
    let offset = baseArchive.length;
    for (const [name, payload] of replacements) {
        const { record } = readRecord(name, baseIndex, baseArchive);
        const size = payload.length;
        assert.equal(payload.readUInt32LE(0), 0xa3c589fc);
        assert.equal(payload.readUInt32LE(20), size - 24);
        payload.writeUInt32LE(checksum(payload.subarray(24)), 4);
        const frame = packRaw(payload);
        assert.deepEqual(unpack(frame, size), payload);

        updatedIndex.writeBigUInt64BE(BigInt(offset), record);
        updatedIndex.writeUInt32BE(frame.length, record + 8);
        updatedIndex.writeUInt32BE(size, record + 12);
        updatedIndex.writeUInt32BE(checksum(frame), record + 16);
        updatedIndex.writeUInt32BE(checksum(payload), record + 20);
        chunks.push(frame);
        offset += frame.length;
    }
    updatedIndex.writeUInt32LE(checksum(updatedIndex.subarray(24)), 4);

    fs.mkdirSync(output);
    const tocFile = path.join(output, 'data_bin.toc');
    const dataFile = path.join(output, 'data_bin_0.dat');
    fs.writeFileSync(tocFile, updatedIndex, { flag: 'wx' });
    fs.writeFileSync(dataFile, Buffer.concat(chunks), { flag: 'wx' });

    const writtenIndex = fs.readFileSync(tocFile);
    const writtenData = fs.readFileSync(dataFile);
    assert.equal(checksum(writtenIndex.subarray(24)), writtenIndex.readUInt32LE(4));
    for (const [name, payload] of replacements) {
        const { record, frame, size } = readRecord(name, writtenIndex, writtenData);
        const writtenPayload = unpack(frame, size);
        assert.equal(checksum(writtenPayload), writtenIndex.readUInt32BE(record + 20));
        assert.deepEqual(writtenPayload, payload);
    }
}

module.exports = { resource, writeReplacement, writeReplacements };
