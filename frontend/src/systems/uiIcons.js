// Biểu tượng pixel 12×12 cho nút bấm trong nhà; vẽ bằng chuỗi, phóng nguyên lần nên luôn nét.
import { Pix, upscale } from './pixelKit.js';

const COLORS = {
  o: '#5b3a4a', p: '#f082a5', l: '#ffd0de', w: '#ffffff', y: '#ffd45e', b: '#c58a57', t: '#f0c999', g: '#7fcf9f', s: '#8ecbf2', r: '#e2627f',
};

const ART = {
  storage: ['............', '...oooooo...', '..o......o..', '.oooooooooo.', '.otttttttto.', '.oooooooooo.', '.obtbttbtbo.', '.otbtbbtbto.', '.obtbttbtbo.', '..obtbbtbo..', '..oooooooo..', '............'],
  paint: ['............', '.ooooooooo..', '.opppppppoo.', '.olllllllo.o', '.ooooooooo.o', '.........o.o', '.....ooooooo', '.....o......', '....ooo.....', '....obo.....', '....obo.....', '....ooo.....'],
  layout: ['............', '.oooooooooo.', '.ollllossso.', '.ollllossso.', '.ollllossso.', '.oooooossso.', '.oyyyyossso.', '.oyyyyooooo.', '.oyyyyogggo.', '.oyyyyogggo.', '.oooooooooo.', '............'],
  save: ['............', '.ooooooooo..', '.opwwwwopoo.', '.opwwowoppo.', '.opwwwwoppo.', '.opoooooppo.', '.oppppppppo.', '.opwwwwwwpo.', '.opwllllwpo.', '.opwwwwwwpo.', '.oooooooooo.', '............'],
  cancel: ['............', '.oo......oo.', 'orro....orro', '.orro..orro.', '..orroorro..', '...orrrro...', '...orrrro...', '..orroorro..', '.orro..orro.', 'orro....orro', '.oo......oo.', '............'],
  rotate: ['............', '....oooo.o..', '..oosssooso.', '.osso..ossso', '.oso..osssso', 'oso....ooooo', 'oso.........', 'oso......oo.', '.oso....oso.', '.ossoooosso.', '..oossssoo..', '....oooo....'],
  move: ['.....oo.....', '....oggo....', '...oggggo...', '....oggo....', '.oo.oggo.oo.', 'oggooggooggo', 'oggggggggggo', '.oo.oggo.oo.', '....oggo....', '...oggggo...', '....oggo....', '.....oo.....'],
  store: ['.....oo.....', '....oppo....', '....oppo....', '..oooppooo..', '..oppppppo..', '...oppppo...', 'ooo.oppo.ooo', 'otto.oo.otto', 'ottooooootto', 'obbttttttbbo', 'obbbbbbbbbbo', 'oooooooooooo'],
  sell: ['............', '....oooo....', '..ooyyyyoo..', '.oyywwyyyyo.', '.oywyooyyyo.', 'oyywyoyyyyyo', 'oyyyyooyyyyo', '.oyyyyoyybo.', '.oyyyooybbo.', '..ooybbboo..', '....oooo....', '............'],
  copy: ['............', '.ooooooo....', '.ossssso....', '.ossssso....', '.osooooooo..', '.osopppppo..', '.osopppppo..', '.ooopppppo..', '...opppppo..', '...opppppo..', '...ooooooo..', '............'],
  deselect: ['............', '.oo.oo.oo...', '.o......o...', '............', '.o......o...', '.o...oo.....', '....owwo....', '.oo.owwwo...', '....owwwwo..', '....owwwoo..', '....owoo....', '.....o......'],
  undo: ['............', '...oo.......', '..opo.......', '.oppooooo...', 'opppppppoo..', '.oppoooppo..', '..opo..oppo.', '...oo...opo.', '........opo.', '.......oppo.', '...oooooo...', '............'],
  redo: ['............', '.......oo...', '.......opo..', '...oooooppo.', '..oopppppppo', '..oppoooppo.', '.oppo..opo..', '.opo...oo...', '.opo........', '.oppo.......', '...oooooo...', '............'],
  lock: ['............', '....oooo....', '...ossslo...', '...os..so...', '...os..so...', '..oooooooo..', '..oyyyyyyo..', '..oywooyyo..', '..oyyooyyo..', '..oyyyyyyo..', '..oooooooo..', '............'],
  stairs: ['............', '........oooo', '........otto', '.....ooootto', '.....ottbbbo', '.....ottbbbo', '..ooootbbbbo', '..ottbbbbbbo', '..ottbbbbbbo', 'oootbbbbbbbo', 'otbbbbbbbbbo', 'oooooooooooo'],
  eye: ['............', '............', '...oooooo...', '..owwwwwwo..', '.owwosoowwo.', 'owwosowsowwo', 'owwossoowwwo', '.owwosoowwo.', '..owwwwwwo..', '...oooooo...', '............', '............'],
  edit: ['.........oo.', '........orro', '.......oyrro', '......oyyyo.', '.....oyyyo..', '....oyyyo...', '...oyyyo....', '..oyyyo.....', '..otyo......', '.otto.......', '.ooo........', '............'],
  lamp: ['....oooo....', '...oyyyyo...', '..oywyyyyo..', '..oywyyyyo..', '..oyyyyyyo..', '...oyyyyo...', '....oyyo....', '....oooo....', '....osso....', '....oooo....', '.....oo.....', '............'],
  book: ['............', '.oooo..oooo.', 'owwwwoowwwwo', 'owllwoowllwo', 'owwwwoowwwwo', 'owllwoowllwo', 'owwwwoowwwwo', 'owllwoowllwo', 'owwwwoowwwwo', 'oppppooppppo', '.oooooooooo.', '............'],
  door: ['..oooooooo..', '..obbbbbbo..', '..obttttbo..', '..obttttbo..', '..obttttbo..', '..obbbbbbo..', '..obbbbyyo..', '..obbbbbbo..', '..obttttbo..', '..obttttbo..', '..obbbbbbo..', '.oooooooooo.'],
  fit: ['ooo......ooo', 'opoo....oopo', 'oopo....opoo', '............', '....oooo....', '....ollo....', '....ollo....', '....oooo....', '............', 'oopo....opoo', 'opoo....oopo', 'ooo......ooo'],
  close: ['............', '............', '..oo....oo..', '..ooo..ooo..', '...oooooo...', '....oooo....', '....oooo....', '...oooooo...', '..ooo..ooo..', '..oo....oo..', '............', '............'],
  like: ['............', '..ooo..ooo..', '.orrrooprro.', 'orwwrrrrrrro', 'orwrrrrrrrro', 'orrrrrrrrrro', '.orrrrrrrro.', '..orrrrrro..', '...orrrro...', '....orro....', '.....oo.....', '............'],
};

const cache = new Map();

/** Cổng xoáy của nút dịch chuyển. */
export function portalIcon(size = 30) {
  if (!cache.has('portal')) {
    const N = 22;
    const c = N / 2 - 0.5;
    const pix = new Pix(N, N).area(0, 0, N, N, (x, y) => {
      const r = Math.hypot(x - c, y - c);
      if (r > 10.6) return null;
      if (r > 9.5) return '#5b4a8a';
      if (r < 1.7) return '#ffffff';
      const arm = (((Math.atan2(y - c, x - c) / Math.PI) * 1.5 + r * 0.34) % 1 + 1) % 1;
      return arm < 0.26 ? '#fff0b8' : arm < 0.5 ? '#ffb3d1' : arm < 0.76 ? '#b79cf0' : '#8fc9f5';
    });
    cache.set('portal', upscale(pix.canvas(), 4).toDataURL());
  }
  const img = new Image(size, size);
  img.src = cache.get('portal');
  img.alt = '';
  img.className = 'px-icon';
  img.style.width = img.style.height = `${size}px`;
  img.draggable = false;
  return img;
}

/** Thẻ <img> của biểu tượng, hiển thị 24×24. */
export function uiIcon(name) {
  if (!cache.has(name)) cache.set(name, upscale(new Pix(12, 12).stamp(0, 0, ART[name], COLORS).canvas(), 4).toDataURL());
  const img = new Image(24, 24);
  img.src = cache.get(name);
  img.alt = '';
  img.className = 'px-icon';
  img.draggable = false;
  return img;
}
