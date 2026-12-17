#!/usr/bin/env python3
"""Single-output generateContent adapter for studio nb3. Requires Pillow."""
import base64
import http.client
import io
import json
import os
from pathlib import Path
import re
import sys
from urllib.parse import urlsplit
from PIL import Image


def local(name):
    if not re.fullmatch('[a-zA-Z0-9_-]+[.]png',name):
        raise ValueError('Expected staged PNG basename')
    path=Path(name)
    if path.is_symlink():
        raise ValueError('Unexpected symlink')
    return path


def save_result(reply, target, size):
    images=[part['inlineData']['data'] for candidate in reply.get('candidates',[])
            for part in candidate.get('content',{}).get('parts',[]) if 'inlineData' in part and not part.get('thought')]
    if len(images)!=1:
        raise ValueError('Expected exactly one image. Check billing before retry.')
    data=base64.b64decode(images[0],validate=True)
    with target.with_suffix('.raw').open('xb') as raw:
        raw.write(data)
    with Image.open(io.BytesIO(data),formats=['PNG']) as im:
        rgba=im.convert('RGBA')
        low,high=rgba.getchannel('A').getextrema()
        if low!=0 or high<128 or abs(im.width*size[1]/(im.height*size[0])-1)>.01:
            raise ValueError('Alpha or aspect failed. Inspect .raw before another request.')
        rgba.resize(size,Image.Resampling.LANCZOS).save(target)


def main(job):
    endpoint=urlsplit(os.environ['NB3_URL'])
    if endpoint.scheme!='https' or not endpoint.hostname or endpoint.username or endpoint.query or endpoint.fragment or not endpoint.path.endswith(':generateContent'):
        raise ValueError('Set an HTTPS generateContent URL without credentials or query')
    if job['mode']=='split' and len(job['outputs'])==1:
        inputs=[job['input']]
        output=job['outputs'][0]
        target=local(output['file'])
        prompt=job['prompt']+' Return one isolated transparent PNG. '+output['description']
    elif job['mode']=='repair':
        inputs=[job['input'],job['mask'],job['reference']]
        target=local(job['output'])
        prompt='Images: isolated part, white repair mask, full reference. Complete white area only. Return isolated transparent PNG. '+job['prompt']
    else:
        raise ValueError('Use one layer per job')
    if target.exists() or target.with_suffix('.raw').exists():
        raise FileExistsError('Use fresh output')
    with Image.open(local(inputs[0])) as im:
        size=im.size
    parts=[dict(inlineData=dict(mimeType='image/png',data=base64.b64encode(local(f).read_bytes()).decode())) for f in inputs]
    parts.append(dict(text=prompt+' Preserve canvas ratio, alignment, line weight and visible colors. No checkerboard.'))
    body=dict(contents=[dict(role='user',parts=parts)],generationConfig=dict(responseModalities=['TEXT','IMAGE']))
    key=os.environ['NB3_KEY'].strip()
    if not key:
        raise ValueError('Missing NB3_KEY')
    auth=os.environ.get('NB3_AUTH','bearer')
    headers={'bearer':{'Authorization':'Bearer '+key},'google':{'x-goog-api-key':key}}[auth]
    headers['Content-Type']='application/json'
    conn=http.client.HTTPSConnection(endpoint.hostname,endpoint.port,timeout=600)
    try:
        conn.request('POST',endpoint.path,json.dumps(body).encode(),headers)
        response=conn.getresponse()
        if response.status!=200:
            raise RuntimeError(f'HTTP {response.status}. Check model, channel and billing. Stopped without retry.')
        save_result(json.load(response),target,size)
    finally:
        conn.close()


if __name__=='__main__':
    main(json.loads(Path(sys.argv[1]).read_bytes()))
