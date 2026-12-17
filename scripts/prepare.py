"""Stage local PNG and editable per-part Nano Banana jobs. No network."""
import argparse
import hashlib
import json
from pathlib import Path
import shutil
from tempfile import TemporaryDirectory
from PIL import Image

PARTS = {
    'back_hair':'Only the rear hair mass. Complete behind neck and face.',
    'body':'Only clothed torso, complete behind neck, sleeves and hanging accessories.',
    'neck':'Only skin of neck. Extend under chin and collar, no clothing.',
    'face':'Blank face skin including forehead and jaw, complete behind hair. Remove all facial features and cast shadows from movable parts.',
    'white':'Only both eye whites, filled behind irises. No lashes or pupils.',
    'iris':'Only both complete irises including hidden tops. Preserve pupils and highlights exactly.',
    'upper':'Only both upper lashes and lid strokes, no brows.',
    'lower':'Only both lower lash lines, no cheeks.',
    'brow':'Only both eyebrows, complete behind bangs.',
    'nose':'Only the original nose marks.',
    'closed':'Only original closed mouth ink.',
    'mouth_open':'Only mouth opened halfway with dark cavity in original position and style.',
    'fringe':'Only front bangs. Complete roots under accessories.',
    'side_hair':'Only side locks, complete behind accessories.',
}


def prepare(image, out):
    if out.exists():
        raise FileExistsError('Use a fresh artwork directory')
    with Image.open(image,formats=['PNG']) as im:
        alpha = im.convert('RGBA').getchannel('A').getextrema()
        if alpha[0] != 0 or alpha[1] < 128:
            raise ValueError('Prepare a transparent master with visible foreground')
        print('Canvas:',im.size)
    out.parent.mkdir(parents=True,exist_ok=True)
    with TemporaryDirectory(dir=out.parent) as tmp:
        stage = Path(tmp)/'art'
        stage.mkdir()
        shutil.copyfile(image,stage/'source.png')
        (stage/'source.sha256').write_text(hashlib.sha256((stage/'source.png').read_bytes()).hexdigest())
        for name,description in PARTS.items():
            job = dict(reference='source.png',layers=[dict(id=name,description=description)])
            (stage/(name+'.json')).write_text(json.dumps(job,indent=2))
        stage.rename(out)
    print(len(PARTS),'draft jobs. Review and adapt before sending.')


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('image',type=Path)
    parser.add_argument('out',type=Path)
    args=parser.parse_args()
    prepare(args.image,args.out.resolve())
