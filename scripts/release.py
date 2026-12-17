"""Package a PSD2Live VTS export with optional extra actions. Python 3.10+."""
import argparse
import hashlib
import json
from pathlib import Path
import re
from tempfile import TemporaryDirectory
import uuid
from zipfile import ZipFile, ZIP_DEFLATED


def require(ok, message):
    if not ok:
        raise ValueError(message)


def encode(obj):
    return json.dumps(obj, ensure_ascii=False, indent=2, allow_nan=False).encode()


def token(value):
    require(re.fullmatch('[A-Za-z0-9][A-Za-z0-9_-]{0,63}', value), 'Invalid ID')
    return value


def add_assets(files, cfg, ref, entries):
    params = {p['Id'] for p in json.loads(files[ref['DisplayInfo']])['Parameters']}
    keys = cfg['Hotkeys']
    for entry in entries:
        ident = token(entry['id'])
        label = entry['name']
        require(label.strip() and all(k['Name'] != label for k in keys), 'Duplicate or empty hotkey')
        asset = entry['data']
        if entry['kind'] == 'expression':
            action = 'ToggleExpression'
            name = ident + '.exp3.json'
            require(asset['Type']=='Live2D Expression' and asset['Parameters'], 'Invalid expression')
            used = {p['Id'] for p in asset['Parameters']}
            require(all(p['Blend'] in ('Add','Multiply','Overwrite') for p in asset['Parameters']), 'Invalid blend')
            require(all(e['Name'] != label for e in ref['Expressions']), 'Duplicate expression')
            ref['Expressions'].append({'Name':label,'File':name})
        else:
            require(entry['kind']=='motion', 'Unsupported kind')
            action = 'TriggerAnimation'
            name = ident + '.motion3.json'
            require(ident not in ref['Motions'] and asset['Version']==3 and asset['Curves'] and len(asset['Curves'])==asset['Meta']['CurveCount'], 'Check motion group or curves')
            used = {c['Id'] for c in asset['Curves'] if c['Target']=='Parameter'}
            ref['Motions'][ident] = [{'File':name}]
        require(used <= params, 'Unknown parameters: ' + str(used-params))
        require(name not in files, 'Asset already exists')
        files[name] = encode(asset)
        hid = uuid.uuid5(uuid.NAMESPACE_URL, cfg['ModelID']+'/'+name).hex
        require(all(k['HotkeyID'] != hid for k in keys), 'Duplicate hotkey ID')
        keys.append(dict(HotkeyID=hid, Name=label, File=name, Action=action,
            Folder='', IsGlobal=False, IsActive=True, Minimized=False, StopsOnLastFrame=False,
            DeactivateAfterKeyTypedAfterMillis=-1, Triggers=dict(Trigger1='',Trigger2='',Trigger3='',ScreenButton=-1)))


def collect(root, extra):
    files = {}
    def include(name):
        path = Path(name)
        require(name and path.as_posix()==name and not path.is_absolute() and '..' not in path.parts and chr(92) not in name, 'Unsafe reference')
        src = (root / path).resolve(strict=True)
        require(src.is_relative_to(root) and src.is_file(), 'External reference')
        data = src.read_bytes()
        require(data, 'Empty file: '+name)
        if name.endswith('.json'):
            json.loads(data)
        files[name] = data
        return data

    configs = list(root.glob('*.vtube.json'))
    require(len(configs)==1, 'Choose one export_vtube-studio folder')
    cfg = json.loads(include(configs[0].name))
    model_name = cfg['FileReferences']['Model']
    require(Path(model_name).parent==Path('.'), 'Expected model3 beside vtube configuration')
    for name in cfg['FileReferences'].values():
        if name:
            include(name)
    model = json.loads(files[model_name])
    ref = model['FileReferences']
    require(include(ref['Moc'])[:4]==b'MOC3', 'Invalid MOC3 header')
    require(ref['Textures'], 'Missing textures')
    for name in ref['Textures']:
        require(include(name).startswith(bytes.fromhex('89504e470d0a1a0a')), 'Invalid PNG')
    for key in ('Physics','Pose','DisplayInfo','UserData'):
        if ref.get(key):
            include(ref[key])
    expressions = ref.setdefault('Expressions', [])
    motions = ref.setdefault('Motions', {})
    keys = cfg.setdefault('Hotkeys', [])
    for item in expressions + [m for group in motions.values() for m in group]:
        include(item['File'])
        if item.get('Sound'):
            include(item['Sound'])
    for key in keys:
        if key.get('File'):
            include(key['File'])
    if extra:
        add_assets(files,cfg,ref,json.loads(extra.read_bytes()))
        files[model_name] = encode(model)
        files[configs[0].name] = encode(cfg)
    require(len(files)==len({n.casefold() for n in files}), 'Case-insensitive path conflict')
    return files, dict(expressions=len(expressions), motions=sum(map(len,motions.values())),
                       hotkeys=len(keys), tracking=len(cfg.get('ParameterSettings',[])))


def build(args):
    root = args.source.resolve(strict=True)
    files, report = collect(root,args.add)
    dest = args.out.resolve()
    require(not dest.is_relative_to(root), 'Choose output outside source')
    dest.mkdir(parents=True, exist_ok=True)
    final = dest / args.version
    require(not final.exists(), 'Use a new release ID')
    with TemporaryDirectory(dir=dest) as tmp:
        stage = Path(tmp)/'candidate'
        stage.mkdir()
        archive = stage / f'{args.name}-{args.version}-VTS.zip'
        with ZipFile(archive,'x',ZIP_DEFLATED) as z:
            for name, data in sorted(files.items()):
                z.writestr(args.name+'/'+name,data)
        with ZipFile(archive) as z:
            require(z.testzip() is None and len(z.namelist())==len(files), 'ZIP verification failed')
        report.update(version=args.version, change=args.note, parent=args.parent,
            sha256=hashlib.sha256(archive.read_bytes()).hexdigest(),
            files={k:hashlib.sha256(v).hexdigest() for k,v in files.items()},
            status='package-checked; Web and VTS acceptance recorded separately')
        (stage/'manifest.json').write_bytes(encode(report))
        stage.rename(final)
    print(final/archive.name)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source',type=Path)
    parser.add_argument('out',type=Path)
    parser.add_argument('name',type=token)
    parser.add_argument('version',type=token)
    parser.add_argument('--parent',default='')
    parser.add_argument('--note',required=True)
    parser.add_argument('--add',type=Path,help='Cumulative native VTS additions')
    build(parser.parse_args())
