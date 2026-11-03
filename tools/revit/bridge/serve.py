"""Local Revit bridge. Credentials are emitted only to the launching terminal."""
import argparse
import json
from pathlib import Path
from urllib.parse import quote
from tools.rhino.bridge.service import BridgeService
from .provider import RevitProvider


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--session', required=True)
    parser.add_argument('--origin', required=True)
    parser.add_argument('--port', type=int, default=0)
    parser.add_argument('--level')
    parser.add_argument('--ground-only',action='store_true')
    parser.add_argument('--phase')
    parser.add_argument('--room',action='append',default=[])
    parser.add_argument('--label')
    parser.add_argument('--enclosure-hints')
    args = parser.parse_args()
    hints=None
    if args.enclosure_hints:
        path=Path(args.enclosure_hints)
        if path.stat().st_size>16384: raise ValueError('The local review hints exceed their size limit.')
        hints=json.loads(path.read_text(encoding='utf-8-sig'))
        if not isinstance(hints,dict) or not isinstance(hints.get('doorMarks'),dict) or len(hints['doorMarks'])>100: raise ValueError('Invalid local review hints.')
        for mark,hint in hints['doorMarks'].items():
            if not isinstance(mark,str) or not isinstance(hint,dict) or hint.get('tag') not in ('wc','corridor','garbage-room','laundry','storage','other') or not all(isinstance(hint.get(key),str) and 0<len(hint[key])<=4096 for key in ('name','evidence')): raise ValueError('Invalid local enclosure label/use hint.')
        corrections=hints.get('doorCorrections',{})
        if not isinstance(corrections,dict) or len(corrections)>100: raise ValueError('Invalid local door corrections.')
        for identifier,correction in corrections.items():
            if not isinstance(identifier,str) or not 0<len(identifier)<=200 or not isinstance(correction,dict) or correction.get('condition')!='level-door' or not isinstance(correction.get('evidence'),str) or not 0<len(correction['evidence'])<=4096: raise ValueError('Invalid local door correction.')
    service = BridgeService(RevitProvider(args.session,level_id=args.level,phase_id=args.phase,room_ids=args.room,label=args.label,hints=hints,ground_only=args.ground_only), allowed_origins=[args.origin], port=args.port).start()
    try:
        link = args.origin + '/?panel=connect#revit=' + quote(json.dumps({'endpoint':service.endpoint,'token':service.token}), safe='')
        print(json.dumps({'link':link}), flush=True)
        input()
    finally: service.stop()


if __name__ == '__main__': main()
