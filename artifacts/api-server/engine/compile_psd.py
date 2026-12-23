"""Compile avatar.psd in the caller's private working directory."""
import io, json, subprocess, sys, zipfile, os
from datetime import datetime, timezone
from pathlib import Path

ROOT=Path(__file__).resolve().parents[3]/'.cache/puppet'

def archive(files):
    buf=io.BytesIO()
    with zipfile.ZipFile(buf,'w',compression=zipfile.ZIP_DEFLATED) as z:
        for key,val in files.items(): z.writestr(key,val if isinstance(val,bytes) else json.dumps(val,ensure_ascii=False))
    return buf.getvalue()

def compile_psd(data):
    print("IRU_COMPILE",file=sys.stderr,flush=True)
    subprocess.run([ROOT/'ps2/bin/psd2live-headless','--input','avatar.psd','--output','out','--atlas','2048','--no-cmo3'],check=True,stdout=sys.stderr,timeout=55)
    out=Path('out'); settings=out/'avatar.model3.json'
    print("IRU_VERIFY",file=sys.stderr,flush=True)
    subprocess.run(['node',Path(__file__).with_name('check.mjs'),settings],check=True,stdout=sys.stderr,timeout=12,env={**os.environ,"IRU_LONG_LOCKS":"1" if data.get("longLocks") else "0"})
    document=json.loads(settings.read_text());refs=document['FileReferences']
    if not any(e['Name']=='Sleepy' for e in refs['Expressions']):
        # Some compiler paths with explicit closed lids omit the sleepy preset.
        sleepy='avatar.sleepy.exp3.json'
        (out/sleepy).write_text(json.dumps(dict(Type='Live2D Expression',FadeInTime=.3,FadeOutTime=.3,
            Parameters=[dict(Id='ParamEye'+side+'Open',Value=.28,Blend='Multiply') for side in ['L','R']])))
        refs['Expressions'].append(dict(Name='Sleepy',File=sleepy))
        settings.write_text(json.dumps(document))
    files=[settings.name,refs['Moc'],refs['Physics'],refs['DisplayInfo'],*refs['Textures'],*[e['File'] for e in refs['Expressions']],*[v['File'] for group in refs['Motions'].values() for v in group]]
    model=archive({f:(out/f).read_bytes() for f in files})
    manifest=dict(format='airi-character-card',version=1,createdAt=datetime.now(timezone.utc).isoformat(),card=dict(path='card.json',spec='chara_card_v3'),resources=dict(displayModel=dict(format='live2d-zip',name='avatar.zip',path='models/body-model.zip',controls=dict(disabledExpressions=[],disabledMotions=[]))))
    card=dict(spec='chara_card_v3',spec_version='3.0',data=dict(name=data['name'],description=data['description'],personality='',scenario='',first_mes='',alternate_greetings=[],group_only_greetings=[],character_version='1.0.0',creator='',creator_notes='',system_prompt='',post_history_instructions='',mes_example='',tags=[],extensions=dict(airi=dict(contextWindow=-1,avatarModels=[],modules={},agents={}))))
    return model,archive({'manifest.json':manifest,'card.json':card,'models/body-model.zip':model})
