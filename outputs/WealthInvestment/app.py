from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
import sync
import phone
import json,sqlite3,datetime as dt,sys,threading,webbrowser,urllib.request,math
ROOT=Path(__file__).resolve().parent
TEST='--test' in sys.argv
PORT=18762 if TEST else 18761
HOST='127.0.0.1:'+str(PORT)
BASE='http://'+HOST
DB=ROOT/('test.sqlite' if TEST else 'wealth.sqlite')
lock=threading.RLock()
def day():return dt.date.today().isoformat()
def dump(o):return json.dumps(o,ensure_ascii=False,allow_nan=False,separators=(',',':'))
def check(b,msg='数据格式错误，请核对文件'):
    if not b:raise ValueError(msg)
def number(x):
    n=float(x);check(math.isfinite(n) and n>=0);return n
def migrate(v):
    check(isinstance(v['manual'],list) and isinstance(v['log'],list))
    a=[]
    for i,x in enumerate(v['manual']):
        y=dict(x,id='old'+str(i),amount=number(x['amount']),active=x['active'],born=day())
        if x['type']=='基金':
            y.update(qty=number(x['qty']),nav=number(x['nav']),cost=None if x.get('cost','') in ('',None) else number(x['cost']))
        a.append(y)
    return dict(version=2,unit=v['unit'],fx=number(v['fx']),src=v['src'],accounts=a,stocks=v['stocks'],legacy=v['log'],events=[],start=day(),rates=[[day(),number(v['fx'])]],plans=[],migrated=True)
def validate(s):
    dt.date.fromisoformat(s['start']);check('2000-01-01'<=s['start']<=day())
    check(all(isinstance(x,list) for x in s['legacy']) and isinstance(s['src'],str))
    check(s['version']==2 and s['unit'] in ['HKD','CNY'] and number(s['fx'])>0)
    check(isinstance(s['accounts'],list) and isinstance(s['plans'],list) and isinstance(s['events'],list) and isinstance(s['legacy'],list))
    check(len({x['id'] for x in s['accounts']})==len(s['accounts']))
    for x in s['accounts']:
        check(x['cur'] in ['CNY','HKD'] and x['type'] in ['现金','储蓄','基金','定期','在途'] and isinstance(x['active'],bool) and isinstance(x['name'],str))
        dt.date.fromisoformat(x['born']);check(isinstance(x['amount'],(int,float)))
        if x['type']=='定期':check(dt.date.fromisoformat(x['begin'])<dt.date.fromisoformat(x['end']));number(x['rate'])
        number(x['amount']);check(x['id'].isalnum());
        if x['type']=='基金':number(x['qty']);number(x['nav'])
    check(isinstance(s['stocks'],list))
    for a in s['stocks']:
        check(number(a['total'])>=number(a['cash']) and a['trend'] and isinstance(a['name'],str))
        for t,v,p in a['trend']:dt.datetime.strptime(t,'%Y%m%d');number(v);float(p)
        for c,n,q,p,v,g in a['hold']:number(q);number(p);number(v);float(g)
        for t,o,n,q,v,f in a['trades']:float(v);float(f)
    for e in s['events']:
        check(e['id'].isalnum() and isinstance(e['changes'],list));dt.date.fromisoformat(e['date'])
    ids={a['id'] for a in s['accounts']}
    for p in s['plans']:check(p['id'].isalnum() and p['fund'] in ids and p['bank'] in ids);dt.date.fromisoformat(p['next'])
    for d,f in s['rates']:dt.date.fromisoformat(d);check(number(f)>0)
    check(len(dump(s).encode())<30000000,'单个账本超过 30 MB，请先导出备份')
def load(c):
    r=c.execute('select id,body from versions order by id desc limit 1').fetchone();return (r[0],json.loads(r[1])) if r else (0,None)
def put(c,s,reason):
    validate(s);rid=c.execute('insert into versions(body,reason) values(?,?)',(dump(s),reason)).lastrowid
    sync.snapshot(c,rid,s);return rid
def init():
    with sqlite3.connect(DB) as c:
        c.executescript('''create table if not exists versions(id integer primary key,body text,reason text,stamp text default (datetime('now','localtime')));create table if not exists original(raw text);''')
        if not load(c)[0]:
            s=migrate(dict(unit='CNY',fx=.85446,src='初始参考值 · 请刷新汇率',manual=[],log=[],stocks=[]));s['migrated']=False;put(c,s,'初始化')
class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args):pass
    def send(self,data,status=200,kind='application/json'):
        if not isinstance(data,bytes):data=dump(data).encode()
        self.send_response(status);self.send_header('Content-Type',kind+'; charset=utf-8');self.send_header('Cache-Control','no-store');self.send_header('X-Frame-Options','DENY');self.send_header('Content-Length',str(len(data)));self.end_headers();self.wfile.write(data)
    def do_GET(self):
        if self.headers.get('Host')!=HOST:return self.send({},403)
        path=self.path.split('?')[0]
        if path=='/mobile':return self.send(phone.status(DB))
        if path in ['/','/style.css','/main.js']:
            return self.send((ROOT/('index.html' if path=='/' else path[1:])).read_bytes(),200,{'/':'text/html','/style.css':'text/css','/main.js':'application/javascript'}[path])
        with sqlite3.connect(DB) as c:
            c.execute('begin')
            if path=='/status':return self.send(dict(rev=c.execute('select max(id) from versions').fetchone()[0],**sync.info(c)))
            if path=='/state':
                rev,s=load(c);return self.send(dict(rev=rev,db=s,today=day(),**sync.info(c)))
            if path=='/history':return self.send(c.execute('select id,reason,stamp from versions order by id desc limit 50').fetchall())
            if path=='/ping':return self.send('WI2')
        self.send({},404)
    def do_POST(self):
        if self.headers.get('Host')!=HOST:return self.send({},403)
        if (self.headers.get('Origin')!=BASE or self.headers.get('X-WI')!='2'):return self.send({},403)
        try:
            size=int(self.headers['Content-Length']);check(0<size<32000000);raw=self.rfile.read(size).decode()
            p=json.loads(raw)
            if self.path=='/mobile':return self.send(phone.configure(DB,p))
            if self.path=='/quit':
                self.send({'ok':True});threading.Thread(target=self.server.shutdown).start();return
            with lock,sqlite3.connect(DB) as c:
                c.execute('begin immediate')
                rev,s=load(c);check(rev==p['rev'],'另一个窗口已保存数据，请刷新后再操作')
                if self.path=='/snapshot':
                    sync.snapshot(c,rev,s);c.commit();return self.send(dict(db=s,rev=rev,today=day(),**sync.info(c)))
                if self.path=='/restore':
                    row=c.execute('select body from versions where id=?',(int(p['id']),)).fetchone();check(row);new=json.loads(row[0]);reason='恢复版本'
                elif self.path=='/import':
                    v=p['data'];reason='导入备份'
                    if isinstance(v,list):new=dict(s,stocks=v);reason='更新证券快照'
                    elif v.get('version')==2:new=v
                    else:
                        new=migrate(v);c.execute('insert into original values(?)',(dump(v),));reason='迁移旧版'
                else:
                    check(self.path=='/save');new=p['db'];reason=str(p['reason'])[:60];check(new['stocks']==s['stocks'],'证券快照仅允许单独导入')
                rid=put(c,new,reason);c.commit();self.send(dict(db=new,rev=rid,today=day(),**sync.info(c)))
        except Exception as ex:self.send({'error':str(ex) if type(ex)==ValueError else '数据格式不匹配，未保存'},400)
def launch():
    webbrowser.open(BASE)
if __name__=='__main__':
    ThreadingHTTPServer.allow_reuse_address=False
    try:server=ThreadingHTTPServer(('127.0.0.1',PORT),Handler)
    except OSError:
        if urllib.request.urlopen(BASE+'/ping',timeout=2).read()==b'"WI2"':webbrowser.open(BASE)
        sys.exit()
    init()
    sync.apply(DB)
    threading.Thread(target=sync.clock,args=(DB,),daemon=True).start()
    threading.Thread(target=phone.worker,args=(DB,),daemon=True).start()
    if not TEST and '--serve' not in sys.argv:threading.Thread(target=launch,daemon=True).start()
    server.serve_forever()
