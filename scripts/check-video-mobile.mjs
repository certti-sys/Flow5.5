// Contrato do player mobile: áudio após gesto, imersivo CSS em vez da
// Fullscreen API no mobile, e rotação para paisagem entra em tela cheia.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const yt = readFileSync('src/components/YouTubePlayer.tsx', 'utf8');
const universal = readFileSync('src/components/UniversalVideoPlayer.tsx', 'utf8');

assert.ok(yt.includes('mute: "1"'), 'embed deve começar mudo (política de autoplay)');
assert.ok(/if \(isMobile\(\) && hasStartedRef\.current\)/.test(yt), 'onReady não desmuta no mobile');
assert.ok(yt.includes('sendCommand("unMute")'), 'falta unMute após o gesto');
assert.ok(yt.includes('sendCommand("setVolume", volume)'), 'falta setVolume após unMute');
assert.ok(/if \(isMobile\(\) && isMuted\)/.test(yt), 'toque no véu não desmuta sem pausar');
assert.ok(yt.includes('orientationchange') && yt.includes('resize'), 'sem listener de rotação');
assert.ok(yt.includes('(orientation: landscape)'), 'sem detecção de paisagem por matchMedia');
assert.ok(yt.includes('setImmersive(true)'), 'rotação não entra em imersivo');
assert.ok(/if \(isMobile\(\)\) \{[\s\S]*?setImmersive\(true\)/.test(yt), 'toggle fullscreen no mobile não usa imersivo');
assert.ok(yt.includes('popstate') && yt.includes('Escape'), 'sem saída do imersivo (voltar/Esc)');
assert.ok(!yt.includes('screen.orientation.lock'), 'orientation.lock não é suportado no mobile');
assert.ok(universal.includes('orientationchange'), 'UniversalVideoPlayer sem listener de rotação');
assert.ok(universal.includes('fixed inset-0 z-[9999]') || universal.includes('position: "fixed"'), 'UniversalVideoPlayer sem imersivo CSS');
// Imersivo precisa de altura explícita por inline style: filhos absolute
// colapsam o container sem aspectRatio, cortando o vídeo (sobrava só áudio).
assert.ok(yt.includes('height: "100dvh"'), 'imersivo do YouTube sem altura explícita');
assert.ok(universal.includes('height: "100dvh"'), 'imersivo universal sem altura explícita');
assert.ok(yt.includes('position: "fixed"'), 'imersivo do YouTube sem position fixed por inline style');

console.log('ok — player mobile: áudio por gesto, imersivo sem toast e rotação em paisagem.');
