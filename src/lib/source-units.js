'use strict';

const crypto = require('node:crypto');
const { tokenCount, prefixWithinTokenLimit } = require('./token-counter');

function sha256(text) { return crypto.createHash('sha256').update(text).digest('hex'); }

/** Exact UTF-16 slices of converted Markdown; headings inside fenced code are ignored. */
function splitSource(text, bookId, maximumTokens = 1200) {
    if (!Number.isSafeInteger(maximumTokens) || maximumTokens < 64) throw new Error('Unit token budget must be at least 64.');
    const boundaries = [{ start: 0, title: 'Opening' }];
    let offset = 0;
    let fence = null;
    for (const line of text.match(/[^\n]*\n|[^\n]+$/g) || []) {
        const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
        if (marker) {
            if (!fence) fence = marker;
            else if (marker[0] === fence[0] && marker.length >= fence.length) fence = null;
        } else if (!fence) {
            const heading = /^#{1,3}[ \t]+(.+?)\s*$/.exec(line);
            if (heading) {
                if (offset === 0) boundaries[0].title = heading[1];
                else boundaries.push({ start: offset, title: heading[1] });
            }
        }
        offset += line.length;
    }
    // Attach heading-only and very short sections to adjacent prose. This keeps
    // source coverage exact without making metadata-only knowledge units.
    const meaningful = [boundaries[0]];
    for (const boundary of boundaries.slice(1)) {
        const previous = meaningful.at(-1);
        const prefix = text.slice(previous.start, boundary.start);
        if (tokenCount(prefix) >= 64) meaningful.push(boundary);
        else if (!/^(?:Author:|Section\s+\d+$|Page\s+\d+$)/i.test(boundary.title) &&
            !prefix.replace(/^#{1,6}[ \t]+[^\n]*$/gm, '').trim()) {
            // Converter labels stay in the slice; the actual chapter names the card.
            previous.title = boundary.title;
        }
    }
    if (meaningful.length > 1 && tokenCount(text.slice(meaningful.at(-1).start)) < 64) meaningful.pop();
    boundaries.splice(0, boundaries.length, ...meaningful);
    const units = [];
    for (let section = 0; section < boundaries.length; section++) {
        let start = boundaries[section].start;
        const end = boundaries[section + 1]?.start ?? text.length;
        let part = 0;
        while (start < end) {
            const remaining = text.slice(start, end);
            let length = prefixWithinTokenLimit(remaining, maximumTokens);
            if (length < remaining.length) {
                // Prefer a paragraph boundary without discarding any characters.
                const paragraph = remaining.lastIndexOf('\n\n', length);
                if (paragraph > length / 2) length = paragraph + 2;
                if (/^[\uDC00-\uDFFF]$/.test(remaining[length] || '')) length--;
            }
            while (length > 0 && tokenCount(remaining.slice(0, length)) > maximumTokens) length--;
            if (length <= 0) throw new Error('Unable to split source within the token budget.');
            const unitText = remaining.slice(0, length);
            const index = units.length + 1;
            units.push({
                id: `unit-${sha256(`${bookId}:${start}:${unitText}`).slice(0, 24)}`, bookId, index,
                title: `${boundaries[section].title}${part ? ` (continued ${part + 1})` : ''}`,
                start, end: start + length, text: unitText, textSha256: sha256(unitText)
            });
            start += length;
            part++;
        }
    }
    if (units.map(unit => unit.text).join('') !== text) throw new Error('Source split failed its coverage check.');
    return units;
}

module.exports = { splitSource, sha256 };
