// Tests G.stableLine and G.lineFits without a shell: tiles that don't touch
// stay where they want; one arriving between two moves them only as much
// as needed (the heavier ones less); none overlap or leave the line.
// Run: gjs -m dev/tests/stable-line.js
import * as G from '../../extension/geometry.js';

let failures = 0;
function check(name, ok, detail = '') {
    if (!ok)
        failures++;
    print(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` ${detail}`}`);
}
const gapsOk = (starts, lengths, length) => starts.every((s, i) =>
    s >= -0.01 && s + lengths[i] <= length + 0.01 && (i === 0 || s >= starts[i - 1] + lengths[i - 1] + G.arrangeGap - 0.01));

{
    const starts = G.stableLine([120, 120, 120], [0, 400, 900], [1, 1, 1], 1200);
    check('tiles apart stay where they are', starts.join() === '0,400,900', starts.join());
}
{
    // Two tiles 128 apart (a 8 px gap); a third wants the middle.
    const lengths = [120, 120, 120];
    const starts = G.stableLine(lengths, [300, 360, 428], [3, 1, 3], 1200);
    const moved = [starts[0] - 300, starts[2] - 428];
    check('an arriving tile pushes its neighbours apart, only as needed', gapsOk(starts, lengths, 1200) &&
        moved[0] < 0 && moved[1] > 0 && Math.abs(starts[1] - 360) < Math.abs(moved[0]) + Math.abs(moved[1]),
        starts.join());
}
{
    // One arriving over a single neighbour: it moves more than the neighbour
    // (weights 1 and 3), and the far tile not at all.
    const lengths = [120, 120, 120];
    const starts = G.stableLine(lengths, [300, 380, 800], [3, 1, 3], 1200);
    check('the heavier neighbour moves less than the arriving one, the far one not at all',
        gapsOk(starts, lengths, 1200) && Math.abs(300 - starts[0]) < Math.abs(starts[1] - 380) && starts[2] === 800,
        starts.join());
}
{
    const lengths = [120, 120];
    const starts = G.stableLine(lengths, [-50, 1150], [1, 1], 1200);
    check('kept inside the line', gapsOk(starts, lengths, 1200) && starts[0] === 0 && starts[1] === 1080,
        starts.join());
}
{
    const lengths = [180, 180, 180, 180];
    const starts = G.stableLine(lengths, [900, 900, 900, 900], [1, 1, 1, 1], 1000);
    check('a pile at the end spreads back from it', gapsOk(starts, lengths, 1000) &&
        Math.abs(starts[3] + 180 - 1000) < 0.01, starts.join());
}
{
    check('fits', G.lineFits([180, 180, 180], 556) && !G.lineFits([180, 180, 180], 550) && G.lineFits([], 0));
}
{
    // Random lines that fit: in order, apart, inside.
    let seed = 11;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    let bad = 0;
    for (let t = 0; t < 300; t++) {
        const n = 1 + Math.floor(random() * 8);
        const lengths = Array.from({length: n}, () => 60 + Math.round(random() * 120));
        const length = lengths.reduce((a, b) => a + b, 0) + G.arrangeGap * (n - 1) + Math.round(random() * 800);
        const wanted = lengths.map(() => Math.round(random() * length)).sort((a, b) => a - b);
        const starts = G.stableLine(lengths, wanted, lengths.map(() => 1 + Math.floor(random() * 3)), length);
        if (!gapsOk(starts, lengths, length) || starts.length !== n)
            bad++;
    }
    check('random lines: in order, apart, inside', bad === 0, `${bad} bad`);
}
print(failures ? `${failures} FAILED` : 'all passed');
