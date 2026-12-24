"""Reproducible academic experiment; synthetic proposals, no real financial advice."""
from pathlib import Path
import json, hashlib, time, joblib
import numpy as np
import pandas as pd
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from sklearn.model_selection import train_test_split
from sklearn.pipeline import Pipeline
from sklearn.compose import ColumnTransformer
from sklearn.preprocessing import StandardScaler, OneHotEncoder
from sklearn.impute import SimpleImputer
from sklearn.dummy import DummyClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import (accuracy_score,precision_score,recall_score,f1_score,average_precision_score,roc_auc_score,confusion_matrix,roc_curve,precision_recall_curve)
from sklearn.inspection import permutation_importance
ROOT=Path(__file__).resolve().parents[1]; OUT=ROOT/'reports'; OUT.mkdir(exist_ok=True)
SEED=19
NUM=['completeness','feasibility','risk','experience','budget']; CAT=['category']
BOUNDS={'completeness':(0,100),'feasibility':(0,100),'risk':(0,100),'experience':(0,20),'budget':(100,100000)}
BASE={'completeness':50,'feasibility':50,'risk':50,'experience':10,'budget':50050,'category':'education'}
def prepare(df):
    df=df.copy()
    for col,(lo,hi) in BOUNDS.items(): df[col]=pd.to_numeric(df[col],errors='coerce').clip(lo,hi)
    return df[NUM+CAT]
def pipeline(est):
    return Pipeline([('preprocess',ColumnTransformer([('num',Pipeline([('impute',SimpleImputer(strategy='median')),('scale',StandardScaler())]),NUM),('cat',Pipeline([('impute',SimpleImputer(strategy='most_frequent')),('encode',OneHotEncoder(handle_unknown='ignore'))]),CAT)])),('model',est)])
def dataset():
    rng=np.random.default_rng(SEED); n=1800
    df=pd.DataFrame({'id':np.arange(n),'completeness':rng.uniform(0,100,n),'feasibility':rng.uniform(0,100,n),'risk':rng.uniform(0,100,n),'experience':rng.uniform(0,20,n),'budget':rng.uniform(100,100000,n),'category':rng.choice(['education','technology','community'],n)})
    score=(.041*(df.completeness-50)+.05*(df.feasibility-50)-.052*(df.risk-50)+.10*(df.experience-10)-.000012*(df.budget-50050)+1.3*((df.completeness>70)&(df.risk<40))+.40*(df.category=='education')+rng.normal(0,1.15,n))
    df['label']=(score>0).astype(int)
    for col in NUM:
        df.loc[rng.choice(n,30,replace=False),col]=np.nan
        df.loc[rng.choice(n,12,replace=False),col]=BOUNDS[col][1]*1.5
    return df
def metrics(y,p):
    c=p>=.5
    return {'accuracy':accuracy_score(y,c),'precision':precision_score(y,c,zero_division=0),'recall':recall_score(y,c,zero_division=0),'f1':f1_score(y,c,zero_division=0),'pr_auc':average_precision_score(y,p),'roc_auc':roc_auc_score(y,p)}
def save(name,title,x='',y=''):
    plt.title(title);plt.xlabel(x);plt.ylabel(y);plt.tight_layout();plt.savefig(OUT/(name+'.png'),dpi=120);plt.close()
def main():
    df=dataset(); df.to_csv(ROOT/'data'/'synthetic.csv',index=False)
    a,t=train_test_split(df,test_size=.2,stratify=df.label,random_state=SEED)
    a,v=train_test_split(a,test_size=.25,stratify=a.label,random_state=SEED)
    assert not(set(a.id)&set(v.id) or set(a.id)&set(t.id) or set(v.id)&set(t.id))
    X,Y=prepare(a),a.label; V,W=prepare(v),v.label; T,U=prepare(t),t.label
    groups={'Baseline':[('prior',DummyClassifier(strategy='prior'))],'Logistic regression':[(str(c),LogisticRegression(C=c,max_iter=1000,random_state=SEED)) for c in [.01,.1,1,10]],'Random forest':[(str(d),RandomForestClassifier(n_estimators=100,max_depth=d,random_state=SEED,n_jobs=1)) for d in [3,5,8,12]]}
    tuning=[]; selected={}; validation={}
    for name,options in groups.items():
        best=-1
        for param,est in options:
            model=pipeline(est);start=time.perf_counter();model.fit(X,Y);duration=time.perf_counter()-start
            f=metrics(W,model.predict_proba(V)[:,1])['f1'];tuning.append({'model':name,'parameter':param,'validation_f1':f})
            if f>best:best=f;selected[name]=(model,param,duration)
        validation[name]=best
    winner=max(validation,key=validation.get); rows=[]; probs={};rng=np.random.default_rng(SEED)
    for name,(m,p,duration) in selected.items():
        st=time.perf_counter();q=m.predict_proba(T)[:,1];lat=(time.perf_counter()-st)/len(T)*1000
        file=OUT/(name.lower().replace(' ','_')+'.joblib');joblib.dump(m,file,compress=3)
        boot=[]
        for _ in range(250):
            i=rng.integers(0,len(U),len(U));boot.append(f1_score(U.iloc[i],q[i]>=.5,zero_division=0))
        rows.append({'name':name,'parameter':p,**metrics(U,q),'f1_low':float(np.quantile(boot,.025)),'f1_high':float(np.quantile(boot,.975)),'train_s':duration,'predict_ms':lat,'size_bytes':file.stat().st_size});probs[name]=q
    m=selected[winner][0];f=ROOT/'ml'/'model.joblib';joblib.dump(m,f,compress=3);digest=hashlib.sha256(f.read_bytes()).hexdigest()
    q=probs[winner];pred=q>=.5;err=np.asarray(pred!=U);cm=confusion_matrix(U,pred)
    imp=permutation_importance(m,T,U,scoring='f1',n_repeats=5,random_state=SEED)
    plt.figure();plt.plot([.25,.5,.75,1], [metrics(W,pipeline(RandomForestClassifier(n_estimators=100,max_depth=int(selected['Random forest'][1]),random_state=SEED)).fit(X.iloc[:int(len(X)*r)],Y.iloc[:int(len(X)*r)]).predict_proba(V)[:,1])['f1'] for r in [.25,.5,.75,1]],'o-');save('01_learning','Random forest learning curve','Fraction of training data','Validation F1')
    plt.figure();plt.imshow(cm,cmap='OrRd');plt.colorbar();plt.xticks([0,1]);plt.yticks([0,1])
    for i in range(2):
        for j in range(2):plt.text(j,i,str(cm[i,j]),ha='center',va='center')
    save('02_confusion','Confusion matrix: '+winner,'Predicted','Actual')
    plt.figure()
    for name,q1 in probs.items():
        x,y,_=roc_curve(U,q1);plt.plot(x,y,label=name)
    plt.legend();save('03_roc','ROC curves','FPR','TPR')
    plt.figure()
    for name,q1 in probs.items():
        p,r,_=precision_recall_curve(U,q1);plt.plot(r,p,label=name)
    plt.legend();save('04_pr','Precision-recall curves','Recall','Precision')
    plt.figure();plt.barh(NUM+CAT,imp.importances_mean,xerr=imp.importances_std,color='#b23b36');save('05_importance','Permutation feature importance','F1 decrease')
    plt.figure();vals=[r['f1'] for r in rows];plt.bar([r['name'] for r in rows],vals,yerr=[[max(0,r['f1']-r['f1_low']) for r in rows],[max(0,r['f1_high']-r['f1']) for r in rows]],color=['#a48b61','#c13d39','#d8ad55']);plt.ylim(0,1.05);plt.xticks(rotation=12);save('06_comparison','Test F1 and 95% bootstrap intervals','','F1')
    plt.figure();rr=[r for r in tuning if r['model']=='Random forest'];plt.plot([int(r['parameter']) for r in rr],[r['validation_f1'] for r in rr],'o-');save('07_hyperparameter','Maximum depth vs quality','Max depth','Validation F1')
    plt.figure();cats=['education','technology','community'];plt.bar(cats,[err[np.asarray(T.category==c)].mean() for c in cats]);save('08_errors_category','Error rate by category','','Error rate')
    plt.figure();bins=pd.cut(T.risk,bins=[-1,25,50,75,100],include_lowest=True);rates=pd.DataFrame({'risk':bins,'error':err}).groupby('risk',observed=True).error.mean();plt.bar([str(x) for x in rates.index],rates.values);plt.xticks(rotation=15);save('09_errors_risk','Error rate by risk range','Risk score','Error rate')
    result={'seed':SEED,'data':'Synthetic independent proposals; no real DAO data','split':{'train':len(a),'validation':len(v),'test':len(t)},'winner':winner,'model_hash':digest,'models':rows,'tuning':tuning,'importance':dict(zip(NUM+CAT,imp.importances_mean.tolist())),'confusion':cm.tolist(),'category_errors':dict(zip(cats,[float(err[np.asarray(T.category==c)].mean()) for c in cats])),'risk_errors':{str(k):float(x) for k,x in rates.items()}}
    (OUT/'metrics.json').write_text(json.dumps(result,indent=2));pd.DataFrame(rows).to_csv(OUT/'comparison.csv',index=False);pd.DataFrame(tuning).to_csv(OUT/'tuning.csv',index=False)
    (ROOT/'MODEL_CARD.md').write_text(f"""# Model card — EmberDAO ML\n\nМодель: {winner}. SHA-256: `{digest}`. Seed: {SEED}.\n\nСинтетичні незалежні навчальні заявки, 60/20/20; категорія кодується one-hot, пропуски заповнюються параметрами, навченими лише на train; числові ознаки обмежені фізично допустимими межами. Валідація обирає гіперпараметри та модель, тест — тільки фінальна оцінка.\n\nМетрики: {json.dumps(metrics(U,q),ensure_ascii=False)}. 95% bootstrap інтервали у reports/metrics.json.\n\nПризначення: академічна демонстрація рекомендацій DAO, без реальних фінансів. Не застосовувати до реальних людей/інвестицій. Мітки побудовані штучно, імовірності не калібровані, перенесення на реальні дані не доведено. Пояснення — локальна зміна прогнозу при заміні ознаки опорним значенням; не причинність і не SHAP.\n""")
    print(winner,digest,rows)
if __name__=='__main__':main()
