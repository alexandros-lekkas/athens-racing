// Preserve the release check's --import entry point. Z4 modules use native ESM.
import {Drive} from '../../game/Tools/browser-drive.js';
if(typeof Drive!=='function')throw new Error('Missing Z4 drive model');
