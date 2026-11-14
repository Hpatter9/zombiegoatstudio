// The starter files, bundled into the app. Keys are paths relative to the project root.
import claudeMd from '../../templates/CLAUDE.md?raw';
import status from '../../templates/studio/STATUS.md?raw';
import backlog from '../../templates/studio/BACKLOG.md?raw';
import log from '../../templates/studio/LOG.md?raw';
import style from '../../templates/studio/art/STYLE.md?raw';
import requests from '../../templates/studio/art/requests.json?raw';

export const TEMPLATES: Record<string, string> = {
  'CLAUDE.md': claudeMd,
  '.studio/STATUS.md': status,
  '.studio/BACKLOG.md': backlog,
  '.studio/LOG.md': log,
  '.studio/art/STYLE.md': style,
  '.studio/art/requests.json': requests,
};
