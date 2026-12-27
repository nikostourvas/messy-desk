// How large windows are drawn near the screen edges and where parked
// windows go. Pure functions on plain rectangles ({x, y, width, height},
// global logical pixels) and sizes ({width, height}), ported from Glance's
// kwin/geometry.cpp and kwin/tuning.h (https://github.com/scottjenson/Glance).

// The edge zones' width, as a fraction of the screen width, is a setting
// (see config.js; the top and bottom zones are as thick). (Glance: 0.25,
// and only the side edges.)
// Scale at the very edge of the screen.
export const minScale = 0.15;
// But parking icons are at least this on their longer side.
export const parkingMinSize = 180;
// Dropped at this scale or larger, a window goes back to full size.
export const parkBelow = 0.99;
// Parking tiles are drawn this large on their longer side. (Glance: 140.)
export const parkingTile = 180;
// Gap between tiles in a line (and between windows put side by side).
export const arrangeGap = 8;
// A tile's app icon (see icons.js): its size, and the part of it that hangs
// below the tile's bottom edge.
export const iconSize = 48;
export const iconBelow = 0.25;

// The gap between tiles in the line at `edge`: in a column, room too for
// the icon hanging below each tile.
export function lineGap(edge) {
    return isRow(edge) ? arrangeGap : arrangeGap + Math.ceil(iconSize * iconBelow);
}
// A line of tiles too long for its edge shrinks, no smaller than this; then
// its tiles overlap (see crowdedLine).
export const crowdedScale = 2 / 3;
// Glides into place, in milliseconds.
export const animationTime = 180;
// Hover previews: a parking tile grows to its app's real size after
// previewDelay (ms) over it, and shrinks back previewGrace after the
// pointer leaves.
export const previewDelay = 300;
// A pointer resting on a stash may still move this far (px) from where it
// came to rest: a hand is never quite still.
export const restSlack = 16;
export const previewGrace = 300;
// Shaking a dragged window: this many changes of horizontal direction
// within shakeTime (ms), each stroke at least shakeStroke px.
export const shakeTurns = 3;
export const shakeStroke = 30;
export const shakeTime = 500;

// Windows pushed aside for a centered one (placeAround): with less than
// minVisible showing, a window counts as hidden, and with wellVisible as
// well shown.
export const minVisible = 32;
export const wellVisible = 120;

// The screen edges windows park at: a column at each side, a row at the
// top and at the bottom.
export const Edge = {LEFT: 0, RIGHT: 1, TOP: 2, BOTTOM: 3};

// The edge across the screen from `edge`.
export function opposite(edge) {
    return {[Edge.LEFT]: Edge.RIGHT, [Edge.RIGHT]: Edge.LEFT, [Edge.TOP]: Edge.BOTTOM, [Edge.BOTTOM]: Edge.TOP}[edge];
}

export function isRow(edge) {
    return edge === Edge.TOP || edge === Edge.BOTTOM;
}

// Along an edge, tiles line up across `pos` (x or y) and `size` (width or
// height): a column at a side, a row at the top or bottom.
export function lineAxis(edge) {
    return isRow(edge) ? {pos: 'x', size: 'width'} : {pos: 'y', size: 'height'};
}

// The span a line of tiles at `edge` may use: the work area's height for a
// column, the screen's width for a row.
export function lineBounds(edge, screen, area) {
    return isRow(edge) ? {start: screen.x, length: screen.width} : {start: area.y, length: area.height};
}

export function clamp(value, min, max) {
    return Math.min(Math.max(value, min), max);
}

export function rect(r) {
    return {x: r.x, y: r.y, width: r.width, height: r.height};
}

export function near(a, b) {
    return Math.abs(a - b) < 0.5;
}

// Stashing (Glance's rule): the scale at which a window, scaled around the
// pointer, has its edge on one side at the point of the curve: full size
// until that edge enters the edge zone, then falling linearly to minScale
// at the screen edge. The drawn edge is at d = pointerToScreenEdge -
// pointerToWindowEdge * s from the screen edge (the latter measured at full
// size), and s = minScale + (1 - minScale) * d / zoneWidth; solved for s
// (above 1: still full size). `floor` replaces minScale.
export function edgeScale(pointerToScreenEdge, pointerToWindowEdge, zoneWidth, floor = minScale) {
    const k = (1 - floor) / zoneWidth;
    return (floor + k * pointerToScreenEdge) / (1 + k * pointerToWindowEdge);
}

// Stashing at an edge that also parks: by the window's edge (edgeScale)
// within `zoneWidth`, but no smaller than `floor`; then, with the pointer
// within `strip` of the screen edge, on down to minScale at the edge (from
// wherever it was as it entered, so nothing jumps).
export function glanceScale(pointerToScreenEdge, pointerToWindowEdge, zoneWidth, floor, strip) {
    const outer = clamp(edgeScale(pointerToScreenEdge, pointerToWindowEdge, zoneWidth, floor), floor, 1);
    if (pointerToScreenEdge >= strip)
        return outer;
    return minScale + (outer - minScale) * Math.max(0, pointerToScreenEdge) / strip;
}

// Scale of a dragged window whose pointer is `pointerToEdge` from a screen
// edge: full size until the pointer is within the edge zone (`zoneWidth`),
// then falling linearly to minScale at the edge. (Glance goes by the
// window's edge instead, so a large window shrinks wherever it is moved
// near an edge.)
export function pointerScale(pointerToEdge, zoneWidth) {
    if (pointerToEdge >= zoneWidth)
        return 1;
    return minScale + (1 - minScale) * Math.max(0, pointerToEdge) / zoneWidth;
}

// How far a span [x, x + width) must move to lie within [start, start +
// length). A span longer than that keeps its start visible.
export function shiftInto(x, width, start, length) {
    const minShift = start - x;
    const maxShift = start + length - (x + width);
    if (minShift > maxShift)
        return minShift;
    return clamp(0, minShift, maxShift);
}

export function shiftOntoScreen(x, width, screen) {
    return shiftInto(x, width, screen.x, screen.width);
}

// The scale of a window of full size `original` in parking: minScale, or
// more if its longer side would be shorter than parkingMinSize.
export function parkingScale(original) {
    return clamp(parkingMinSize / Math.max(original.width, original.height), minScale, 1);
}

// The scale of a parking tile of a window of full size `original` at
// `edge`: parkingTile on its longer side (less for a window smaller than
// that at parking size), and no more than `maxLength` along the edge (its
// height at a side, its width at the top or bottom: the tile length
// setting).
export function tileScale(edge, original, maxLength = parkingTile) {
    const longer = Math.max(original.width, original.height);
    const along = original[lineAxis(edge).size];
    return Math.min(Math.min(parkingTile, longer * parkingScale(original)) / longer, maxLength / along);
}

// A parking tile (at tileScale) against `edge` (for the top and bottom, the
// work area `area`'s: below the top bar, above any bottom panel), centered
// at `center` along it (y at a side, x at the top or bottom), kept on
// screen.
export function parkingTileRect(edge, original, center, screen, area, maxLength = parkingTile) {
    const factor = tileScale(edge, original, maxLength);
    const width = original.width * factor;
    const height = original.height * factor;
    if (isRow(edge)) {
        const x = clamp(center - width / 2, screen.x, Math.max(screen.x, screen.x + screen.width - width));
        const y = edge === Edge.TOP ? area.y : area.y + area.height - height;
        return {x, y, width, height};
    }
    const x = edge === Edge.LEFT ? screen.x : screen.x + screen.width - width;
    const y = clamp(center - height / 2, area.y, Math.max(area.y, area.y + area.height - height));
    return {x, y, width, height};
}

// A line of tiles of natural `lengths` along it, in `length`: where each
// starts (from the line's start) and the scale all are drawn at. They are
// centered, `gap` apart, if they fit; else they shrink together until
// they do, but no smaller than crowdedScale; then they overlap evenly, so
// the line fills `length` and every tile still shows a part.
export function crowdedLine(lengths, length, gap0 = arrangeGap) {
    const n = lengths.length;
    const gaps = gap0 * Math.max(0, n - 1);
    const sum = lengths.reduce((a, b) => a + b, 0);
    const scale = sum + gaps <= length ? 1 : Math.max(crowdedScale, (length - gaps) / sum);
    const used = sum * scale;
    const gap = n > 1 && used + gaps > length + 0.5 ? (length - used) / (n - 1) : gap0;
    const span = used + gap * Math.max(0, n - 1);
    let start = Math.max(0, (length - span) / 2);
    const starts = lengths.map(l => {
        const at = start;
        start += l * scale + gap;
        return at;
    });
    return {scale, starts};
}

// Whether tiles of natural `lengths` fit in a line of `length`, `gap`
// apart, at their size.
export function lineFits(lengths, length, gap = arrangeGap) {
    return lengths.reduce((a, b) => a + b, 0) + gap * Math.max(0, lengths.length - 1) <= length + 0.5;
}

// A line of tiles of `lengths` that fit in `length` (see lineFits), each
// wanting to start at `wanted[i]` (from the line's start; in this order
// along it): where each starts, `gap` apart, inside the line, moved as
// little as can be (least squares, each move counted `weights[i]` times: a
// heavier tile moves less). Tiles that don't touch stay where they want.
export function stableLine(lengths, wanted, weights, length, gap = arrangeGap) {
    const offsets = [];
    let offset = 0;
    for (const l of lengths) {
        offsets.push(offset);
        offset += l + gap;
    }
    const span = Math.max(0, offset - gap);
    // Each start less its offset may only grow along the line: pool
    // adjacent violators (weighted isotonic regression), then keep all in.
    const blocks = [];
    wanted.forEach((w, i) => {
        blocks.push({value: w - offsets[i], weight: weights[i], count: 1});
        while (blocks.length > 1 && blocks.at(-2).value > blocks.at(-1).value) {
            const b = blocks.pop();
            const a = blocks.at(-1);
            a.value = (a.value * a.weight + b.value * b.weight) / (a.weight + b.weight);
            a.weight += b.weight;
            a.count += b.count;
        }
    });
    const starts = [];
    for (const {value, count} of blocks) {
        for (let k = 0; k < count; k++)
            starts.push(clamp(value, 0, Math.max(0, length - span)) + offsets[starts.length]);
    }
    return starts;
}

// Of `edges`, the one nearest the middle of `r` on `screen` (null if none).
export function nearestEdge(edges, r, screen) {
    const distance = {
        [Edge.LEFT]: r.x + r.width / 2 - screen.x,
        [Edge.RIGHT]: screen.x + screen.width - (r.x + r.width / 2),
        [Edge.TOP]: r.y + r.height / 2 - screen.y,
        [Edge.BOTTOM]: screen.y + screen.height - (r.y + r.height / 2),
    };
    return edges.length ? edges.reduce((a, b) => distance[b] < distance[a] ? b : a) : null;
}

// The center of `r` along a line of tiles at `edge`.
export function lineCenter(edge, r) {
    const {pos, size} = lineAxis(edge);
    return r[pos] + r[size] / 2;
}

// The part of the work area `area` clear of the lines of tiles at `edges`
// (a tile's thickness and a gap in from each, whether tiles are there or
// not), where declutter pushes windows aside to.
export function clearOfTiles(screen, area, edges) {
    const thickness = parkingTile + arrangeGap;
    let left = area.x, right = area.x + area.width;
    let top = area.y, bottom = area.y + area.height;
    if (edges.includes(Edge.LEFT))
        left = Math.max(left, screen.x + thickness);
    if (edges.includes(Edge.RIGHT))
        right = Math.min(right, screen.x + screen.width - thickness);
    if (edges.includes(Edge.TOP))
        top += thickness;
    if (edges.includes(Edge.BOTTOM))
        bottom -= thickness;
    return {x: left, y: top, width: right - left, height: bottom - top};
}

// A stash column (Glance's declutter): windows of full sizes `sizes`, top
// to bottom, at one common scale that fits them into the width of `band`
// (the stash zone beside the tiles) and, arrangeGap apart, into the work
// area's height, but no larger than full size and no smaller than `floor`
// (the smallest stash size setting). Centered in both if they fit; else a
// window wider than the band reaches inward from its outer side (`atLeft`:
// the band is at the left), and a column taller than the area overlaps
// evenly from top to bottom, each window showing its top. Returns the
// places and whether they fit (no overlapping).
export function stashColumn(sizes, band, area, floor = minScale, atLeft = true) {
    const gaps = arrangeGap * (sizes.length - 1);
    const total = sizes.reduce((sum, size) => sum + size.height, 0);
    const widest = Math.max(...sizes.map(size => size.width));
    const scale = clamp(Math.min(band.width / widest, (area.height - gaps) / total), floor, 1);
    const heights = sizes.map(size => size.height * scale);
    const fits = total * scale + gaps <= area.height;
    // Overlapping: from the top of the area to its bottom, in even steps.
    const step = sizes.length > 1
        ? (area.height - heights[heights.length - 1]) / (sizes.length - 1)
        : 0;
    let y = fits ? area.y + (area.height - total * scale - gaps) / 2 : area.y;
    const places = sizes.map((size, i) => {
        const width = size.width * scale;
        const x = width <= band.width
            ? band.x + (band.width - width) / 2
            : atLeft ? band.x : band.x + band.width - width;
        const r = {x, y, width, height: heights[i]};
        y += fits ? heights[i] + arrangeGap : step;
        return r;
    });
    return {places, fits};
}

// A stash grid (Super+triple-click, see Declutter): windows of full sizes
// `sizes`, in order, in rows of as many as leave them largest, all at one
// scale that fits the rows (their windows arrangeGap apart) side by side
// and one above the other into `room`, but no larger than full size. Each
// row is centered, and the rows together. Returns {places, scale}.
export function stashGrid(sizes, room) {
    let best = null;
    for (let columns = 1; columns <= sizes.length; columns++) {
        const rows = [];
        for (let i = 0; i < sizes.length; i += columns)
            rows.push(sizes.slice(i, i + columns));
        const byWidth = Math.min(...rows.map(row =>
            (room.width - arrangeGap * (row.length - 1)) / row.reduce((sum, s) => sum + s.width, 0)));
        const byHeight = (room.height - arrangeGap * (rows.length - 1)) /
            rows.reduce((sum, row) => sum + Math.max(...row.map(s => s.height)), 0);
        const scale = Math.min(byWidth, byHeight, 1);
        if (scale > 0 && (!best || scale > best.scale + 1e-3))
            best = {columns, scale};
    }
    if (!best)
        return {places: [], scale: 0};
    const {columns, scale} = best;
    const rows = [];
    for (let i = 0; i < sizes.length; i += columns)
        rows.push(sizes.slice(i, i + columns).map((_, j) => i + j));
    const heights = rows.map(row => Math.max(...row.map(i => sizes[i].height * scale)));
    let y = room.y + (room.height - heights.reduce((a, b) => a + b, 0) - arrangeGap * (rows.length - 1)) / 2;
    const places = [];
    rows.forEach((row, r) => {
        const width = row.reduce((sum, i) => sum + sizes[i].width * scale, 0) + arrangeGap * (row.length - 1);
        let x = room.x + (room.width - width) / 2;
        for (const i of row) {
            const w = sizes[i].width * scale, h = sizes[i].height * scale;
            places[i] = {
                x: Math.round(x), y: Math.round(y + (heights[r] - h) / 2),
                width: Math.round(w), height: Math.round(h),
            };
            x += w + arrangeGap;
        }
        y += heights[r] + arrangeGap;
    });
    return {places, scale};
}

function overlaps(a, b) {
    return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

// What is left of `r` with `cover` taken out, as rectangles.
function subtract(r, cover) {
    if (!overlaps(r, cover))
        return [r];
    const [right, bottom] = [r.x + r.width, r.y + r.height];
    const [coverRight, coverBottom] = [cover.x + cover.width, cover.y + cover.height];
    const y = Math.max(r.y, cover.y);
    const height = Math.min(bottom, coverBottom) - y;
    const pieces = [];
    if (r.y < cover.y)
        pieces.push({...r, height: cover.y - r.y});
    if (coverBottom < bottom)
        pieces.push({...r, y: coverBottom, height: bottom - coverBottom});
    if (r.x < cover.x)
        pieces.push({x: r.x, y, width: cover.x - r.x, height});
    if (coverRight < right)
        pieces.push({x: coverRight, y, width: right - coverRight, height});
    return pieces;
}

// How much of `r` shows inside `area` under `covers`: the shorter side of
// its largest visible piece.
export function visibleSize(r, covers, area) {
    const x = Math.max(r.x, area.x);
    const y = Math.max(r.y, area.y);
    const width = Math.min(r.x + r.width, area.x + area.width) - x;
    const height = Math.min(r.y + r.height, area.y + area.height) - y;
    if (width <= 0 || height <= 0)
        return 0;
    let pieces = [{x, y, width, height}];
    for (const cover of covers)
        pieces = pieces.flatMap(piece => subtract(piece, cover));
    return Math.max(0, ...pieces.map(piece => Math.min(piece.width, piece.height)));
}

// The area of `r` that shows inside `area` under `covers`.
function visibleArea(r, covers, area) {
    const x = Math.max(r.x, area.x);
    const y = Math.max(r.y, area.y);
    const width = Math.min(r.x + r.width, area.x + area.width) - x;
    const height = Math.min(r.y + r.height, area.y + area.height) - y;
    if (width <= 0 || height <= 0)
        return 0;
    let pieces = [{x, y, width, height}];
    for (const cover of covers)
        pieces = pieces.flatMap(piece => subtract(piece, cover));
    return pieces.reduce((sum, piece) => sum + piece.width * piece.height, 0);
}

// How much of `length` each of `widths` gets: equal shares, but none more
// than its own width.
function strips(widths, length) {
    const shares = new Array(widths.length);
    let rest = length;
    [...widths.keys()].sort((a, b) => widths[a] - widths[b]).forEach((i, done) => {
        shares[i] = Math.min(widths[i], rest / (widths.length - done));
        rest -= shares[i];
    });
    return shares;
}

// `windows` (bottom to top of the stack) with those at the indices `moving`
// aside of `center`, inside `room` (smaller if they don't fit): the first
// `split` of them from the left to its left, the rest to its right. On each
// side, the higher in the stack the nearer to `center`, so that each shows a
// strip beyond the ones above it, on the side away from `center`, and (with
// more than one on a side) cascading down the room. One so wide
// it would pass the room's far end stops there, and those below it go beyond
// it.
function layoutAside(center, room, windows, moving, split) {
    const placed = [...windows];
    const fitted = i => ({
        ...windows[i],
        width: Math.min(windows[i].width, room.width),
        height: Math.min(windows[i].height, room.height),
    });
    const place = (indices, atLeft) => {
        const [start, end] = atLeft
            ? [room.x, center.x]
            : [center.x + center.width, room.x + room.width];
        const topFirst = [...indices].sort((a, b) => b - a);
        let reach = atLeft ? end : start;
        // With more than one on a side, they cascade down the room too: the
        // farthest (lowest in the stack) at the top, the nearest at the
        // bottom, so each also shows its top above the ones over it.
        const last = topFirst.length - 1;
        const cascadeY = (r, n) => last > 0
            ? room.y + Math.max(0, room.height - r.height) * (last - n) / last
            : r.y + shiftInto(r.y, r.height, room.y, room.height);
        topFirst.forEach((i, n) => {
            const r = fitted(i);
            const below = topFirst.slice(n).map(j => fitted(j).width);
            const share = strips(below, Math.max(0, atLeft ? reach - start : end - reach))[0];
            const x = clamp(atLeft ? reach - share : reach + share - r.width,
                room.x, room.x + room.width - r.width);
            reach = atLeft ? x : x + r.width;
            placed[i] = {
                ...r,
                x: Math.round(x),
                y: Math.round(cascadeY(r, n)),
            };
        });
    };
    const fromLeft = [...moving].sort((a, b) =>
        windows[a].x + windows[a].width / 2 - (windows[b].x + windows[b].width / 2));
    place(fromLeft.slice(0, split), true);
    place(fromLeft.slice(split), false);
    return placed;
}

// Where to put `windows` (rectangles, bottom to top of the stack) around
// `center`, which is on top of them: those in its way go aside into `room`
// (see layoutAside), to whichever sides leave them all showing, well if
// possible, moving them the least. One out of its way stays unless it is
// hidden or hides another that can't show otherwise. Staying in `room`, not
// all can always show: a window that fills it leaves no room beside it.
//
// `fixed` are windows that don't move (stashes), as {rect, under}: `under`
// the indices of the `windows` above them in the stack. The sides are
// chosen so that they too still show if they can.
export function placeAround(center, room, area, windows, fixed = []) {
    const all = [...windows.keys()];
    const moving = new Set(all.filter(i => overlaps(windows[i], center)));
    for (;;) {
        let best = null;
        for (let split = 0; split <= moving.size; split++) {
            const placed = layoutAside(center, room, windows, moving, split);
            const shown = placed.map((r, i) => visibleSize(r, [center, ...placed.slice(i + 1)], area));
            const fixedShown = fixed.map(({rect, under}) =>
                visibleSize(rect, [center, ...under.map(i => placed[i])], area));
            const tried = {
                placed, shown,
                hidden: [...shown, ...fixedShown].filter(size => size < minVisible).length,
                worst: Math.min(wellVisible, ...shown, ...fixedShown),
                total: placed.reduce((sum, r, i) => sum + visibleArea(r, [center, ...placed.slice(i + 1)], area), 0),
                moved: placed.reduce((sum, r, i) => sum + Math.abs(r.x - windows[i].x) + Math.abs(r.y - windows[i].y), 0),
            };
            if (!best || (tried.hidden - best.hidden || best.worst - tried.worst ||
                best.total - tried.total || tried.moved - best.moved) < 0)
                best = tried;
        }
        const hidden = all.filter(i => best.shown[i] < minVisible);
        let more = hidden.filter(i => !moving.has(i));
        if (!more.length) {
            more = hidden.flatMap(i => all.filter(j => j > i && !moving.has(j) &&
                overlaps(best.placed[i], windows[j])));
        }
        if (!more.length)
            return best.placed;
        more.forEach(i => moving.add(i));
    }
}

// What a window showing `shown` (see visibleSize) keeps when another is put
// over it: one well in sight (wellVisible) stays so, one in sight
// (minVisible) stays in sight; one hidden already needs nothing.
export function keepShowing(shown) {
    return shown >= wellVisible ? wellVisible : shown >= minVisible ? minVisible : 0;
}

// Where to put a window of `size` that is on top of `windows` ({rect,
// covers, need}: each window under it, what else covers that one, and how
// much of it must show; by default what it shows inside `area` without it,
// see keepShowing): inside `room`, as near `near` (a top-left corner, where
// it was put) as can be, on a grid of `step` and lined up with the edges of
// the room and of the windows. With `self` ({covers, need}: the windows
// over it), it must also show at least `need` itself. Null if there is no
// such place (or it is larger than the room).
export function freeSpot(size, near, room, area, windows, self = null, step = 16) {
    if (size.width > room.width || size.height > room.height)
        return null;
    const needs = windows.map(({rect, covers, need}) => need ?? keepShowing(visibleSize(rect, covers, area)));
    const maxX = room.x + room.width - size.width;
    const maxY = room.y + room.height - size.height;
    const along = (min, max, wanted, starts) => {
        const values = new Set([min, max, clamp(Math.round(wanted), min, max)]);
        for (let v = min; v < max; v += step)
            values.add(v);
        for (const v of starts)
            if (v >= min && v <= max)
                values.add(Math.round(v));
        return [...values];
    };
    // Beside each window, or lined up with it.
    const others = [...windows.map(({rect}) => rect), ...self?.covers ?? []];
    const xs = along(room.x, maxX, near.x, others.flatMap(rect =>
        [rect.x - size.width - arrangeGap, rect.x + rect.width + arrangeGap, rect.x, rect.x + rect.width - size.width]));
    const ys = along(room.y, maxY, near.y, others.flatMap(rect =>
        [rect.y - size.height - arrangeGap, rect.y + rect.height + arrangeGap, rect.y, rect.y + rect.height - size.height]));
    const spots = xs.flatMap(x => ys.map(y => ({x, y, d: (x - near.x) ** 2 + (y - near.y) ** 2})))
        .sort((a, b) => a.d - b.d);
    for (const {x, y} of spots) {
        const r = {x, y, width: size.width, height: size.height};
        if ((!self || visibleSize(r, self.covers, area) >= self.need) &&
            windows.every(({rect, covers}, i) => visibleSize(rect, [...covers, r], area) >= needs[i]))
            return r;
    }
    return null;
}

// `box` moved as little as needed to lie within `area` (a bigger box keeps
// its top-left corner in).
export function keptIn(box, area) {
    return {
        ...box,
        x: box.x + shiftInto(box.x, box.width, area.x, area.width),
        y: box.y + shiftInto(box.y, box.height, area.y, area.height),
    };
}

export function lerpRect(a, b, e) {
    return {
        x: a.x + (b.x - a.x) * e,
        y: a.y + (b.y - a.y) * e,
        width: a.width + (b.width - a.width) * e,
        height: a.height + (b.height - a.height) * e,
    };
}

export function easeOut(t) {
    return 1 - (1 - t) ** 3;
}
