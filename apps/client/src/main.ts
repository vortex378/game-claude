import '@fontsource/chakra-petch/500.css';
import '@fontsource/chakra-petch/600.css';
import '@fontsource/chakra-petch/700.css';
import '@fontsource/chakra-petch/700-italic.css';
import './styles.css';

// The game module creates the WebGL renderer on import; if the device cannot
// run WebGL, say so instead of showing a blank screen.
import('./game/app').catch((e: unknown) => {
  console.error(e);
  const el = document.getElementById('loading');
  if (el) el.textContent = 'This device could not start 3D graphics (WebGL). Try updating your browser or phone.';
});
