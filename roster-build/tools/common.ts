// Shared constants of the PHOENIX26 FBS build.
import { fileURLToPath } from 'node:url';
// the PHOENIX26 roster save (USR-DATA) this build starts from: PHOENIX26_USR, else BLUS31159-ROSTER-PHOENIX26 next to
// the roster pipeline folder
export const PHOENIX_USR = process.env.PHOENIX26_USR ?? fileURLToPath(new URL('../../../BLUS31159-ROSTER-PHOENIX26/USR-DATA', import.meta.url));
export const RATING_FIELDS = ['PSPD', 'PSTR', 'PAGI', 'PACC', 'PAWR', 'PBTK', 'PTRK', 'PESV', 'PBCV', 'PSAR', 'PSMV', 'PJMV', 'PCAR', 'PCTH', 'SPCT', 'TRAF', 'PRTR', 'PJMP',
  'PTHP', 'PTHA', 'PTAK', 'PHIT', 'PPMV', 'PFMV', 'PBSH', 'PPRS', 'PPRC', 'PMCV', 'PZCV', 'PYRS', 'RELS', 'PPBK', 'PPBF', 'PPBS', 'PRBK', 'PBFW',
  'PRBS', 'PIBL', 'PKPR', 'PKAC', 'PKRT', 'PSTA', 'PINJ'];
export const BODY_FIELDS = ['BSAA', 'BSBA', 'BSCA', 'BSFA', 'BSGA', 'BSPA', 'BSSA', 'BSTA', 'BSWA', 'BSAT', 'BSBT', 'BSCT', 'BSFT', 'BSGT', 'BSPT', 'BSST', 'BSTT', 'BSWT'];
export const DONOR_FIELDS = [...RATING_FIELDS, 'POVR', 'PIMP', 'PTEN', ...BODY_FIELDS];
