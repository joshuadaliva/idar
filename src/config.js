// The sample ID, shown when the link has no ?id=. IDs from the editor use the same format.
// x, y, w, h are pixels on the 720 x 1080 design. depth = how far the part lifts off the ID.
// move: 'spin' | 'float' | 'pulse' | 'talk'
export const ID = {
  name: 'Joshua',
  role: 'Web developer',
  links: [{ label: 'GitHub', url: 'https://github.com/joshuadaliva' }],

  // What the mascot says: hello = when the ID is scanned, tap = when the mascot is tapped.
  // Without a recording, the mascot babbles. Your own IDs can have a recorded voice.
  hello: [
    { text: 'Kumusta! Ito ang ID ni Joshua.', voice: null },
    { text: 'Uy, nandito ka ulit!', voice: null },
  ],
  tap: [
    { text: 'Web developer siya. Kilalanin mo!', voice: null },
    { text: 'Hahaha! Nakikiliti ako!', voice: null },
  ],

  target: { width: 720, height: 836 }, // the part of the design that the camera looks for
  targetFile: 'target.mind',
  design: 'id-design.png',
  background: 'patch.png',
  url: (file) => (['target.mind', 'id-design.png'].includes(file) ? '/' : '/parts/') + file,

  parts: [
    { img: 'star', x: 95, y: 275, w: 530, h: 530, depth: 100, move: 'spin' },
    { img: 'title', x: 40, y: 70, w: 640, h: 210, depth: 170, move: 'pulse', makeRoom: true },
    { img: 'mascot', x: 175, y: 395, w: 370, h: 425, depth: 280, move: 'talk', face: true },
    { img: 'spark', x: 52, y: 330, w: 92, h: 92, depth: 330, move: 'float' },
    { img: 'bolt', x: 590, y: 318, w: 104, h: 104, depth: 230, move: 'float' },
    { img: 'bolt', x: 44, y: 640, w: 104, h: 104, depth: 220, move: 'float' },
    { img: 'spark', x: 592, y: 660, w: 86, h: 86, depth: 360, move: 'float' },
  ],
}
