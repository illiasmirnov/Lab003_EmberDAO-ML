import sys,json,hashlib,joblib
import pandas as pd
from train import ROOT,prepare,BASE
file=ROOT/'ml'/'model.joblib'
model=joblib.load(file)
x=json.load(sys.stdin); df=prepare(pd.DataFrame([x])); p=float(model.predict_proba(df)[0,1]); factors=[]
for key,value in BASE.items():
    copy=dict(x);copy[key]=value
    delta=p-float(model.predict_proba(prepare(pd.DataFrame([copy])))[0,1])
    factors.append({'feature':key,'delta':delta})
print(json.dumps({'recommendation':p>=.5,'probability':p,'confidence':max(p,1-p),'factors':sorted(factors,key=lambda x:abs(x['delta']),reverse=True),'version':hashlib.sha256(file.read_bytes()).hexdigest()}))
