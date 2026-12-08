// Tests G.freeSpot without a shell: a new window put over a small one moves
// the least to leave it well in sight (G.wellVisible); one with nowhere to
// go gets null; in random layouts, a spot found leaves every window what
// G.keepShowing asks.
// Run: gjs -m dev/tests/free-spot.js
import * as G from '../../extension/geometry.js';

let failures = 0;
function check(name, ok, detail = '') {
    if (!ok)
        failures++;
    print(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` ${detail}`}`);
}
const rect = (x, y, width, height) => ({x, y, width, height});
const area = rect(0, 32, 2880, 1588);
const below = rects => rects.map((r, i) => ({rect: r, covers: rects.slice(i + 1)}));

{
    // Calculator-sized, fully under where the new window was put.
    const calc = rect(400, 300, 360, 616);
    const spot = G.freeSpot({width: 800, height: 700}, {x: 300, y: 250}, area, area, below([calc]));
    check('moves off a small window it buried, leaving it well in sight', !!spot &&
        G.visibleSize(calc, [spot], area) >= G.wellVisible, JSON.stringify(spot));
    const moved = spot && Math.hypot(spot.x - 300, spot.y - 250);
    check('moves only a little', moved !== null && moved < 500, `moved ${moved}`);
}
{
    // Already clear: stays where it was put.
    const other = rect(2000, 300, 400, 400);
    const spot = G.freeSpot({width: 800, height: 600}, {x: 300, y: 250}, area, area, below([other]));
    check('stays put when it buries nothing', spot?.x === 300 && spot?.y === 250, JSON.stringify(spot));
}
{
    // Small windows everywhere in a small room: no spot.
    const room = rect(0, 32, 1280, 768);
    const smalls = [];
    for (let x = 0; x < 1280; x += 200)
        for (let y = 32; y < 800; y += 200)
            smalls.push(rect(x + 20, y + 20, 150, 150));
    const spot = G.freeSpot({width: 1200, height: 700}, {x: 40, y: 60}, room, room, below(smalls));
    check('no spot when every place buries one', spot === null, JSON.stringify(spot));
}
{
    const spot = G.freeSpot({width: 3000, height: 700}, {x: 0, y: 32}, area, area, []);
    check('no spot when larger than the room', spot === null);
}
{
    // Coming back under a window opened since (`self`): it moves to where it
    // shows well itself, keeping the window under it in sight.
    const over = rect(800, 200, 1200, 900);
    const under = rect(100, 100, 500, 400);
    const spot = G.freeSpot({width: 900, height: 700}, {x: 900, y: 300}, area, area, below([under]),
        {covers: [over], need: G.wellVisible});
    check('shows well itself when something is over it', !!spot &&
        G.visibleSize(spot, [over], area) >= G.wellVisible &&
        G.visibleSize(under, [spot], area) >= G.wellVisible, JSON.stringify(spot));
    const none = G.freeSpot({width: 2880, height: 1588}, {x: 0, y: 32}, area, area, [],
        {covers: [rect(0, 32, 2880, 1588)], need: G.minVisible});
    check('no spot when every place leaves it hidden', none === null, JSON.stringify(none));
}
{
    // An explicit need: a window showing a strip must keep 300 px.
    const under = rect(400, 300, 600, 600);
    const spot = G.freeSpot({width: 800, height: 600}, {x: 300, y: 250}, area, area,
        [{rect: under, covers: [], need: 300}]);
    check('keeps an explicit need', !!spot && G.visibleSize(under, [spot], area) >= 300, JSON.stringify(spot));
}
{
    // Random layouts: any spot found buries nothing and lies in the room.
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    let bad = 0, found = 0;
    for (let t = 0; t < 200; t++) {
        const rects = [];
        for (let i = 0; i < 2 + Math.floor(random() * 6); i++) {
            const w = 200 + random() * 1000, h = 200 + random() * 800;
            rects.push(rect(Math.round(random() * (2880 - w)), Math.round(32 + random() * (1588 - h)), Math.round(w), Math.round(h)));
        }
        const windows = below(rects).filter(({rect: r, covers}) => G.visibleSize(r, covers, area) >= G.minVisible);
        const size = {width: Math.round(300 + random() * 1000), height: Math.round(300 + random() * 800)};
        const spot = G.freeSpot(size, {x: 500, y: 300}, area, area, windows);
        if (!spot)
            continue;
        found++;
        const inRoom = spot.x >= area.x && spot.y >= area.y && spot.x + spot.width <= area.x + area.width &&
            spot.y + spot.height <= area.y + area.height;
        if (!inRoom || windows.some(({rect: r, covers}) =>
            G.visibleSize(r, [...covers, spot], area) < G.keepShowing(G.visibleSize(r, covers, area))))
            bad++;
    }
    check(`random layouts: ${found} spots found, all leaving the others in sight`, bad === 0, `${bad} bad`);
}
print(failures ? `${failures} FAILED` : 'all passed');
