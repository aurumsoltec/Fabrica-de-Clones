/** Renders the token CSS to stdout, so the generator never writes from inside src. */
import { renderTokenCss } from './css';
process.stdout.write(renderTokenCss());
