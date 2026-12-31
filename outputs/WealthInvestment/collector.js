// Runs in the Codex tools environment with the user's connected read-only MCP.
(async (tools,root)=>{
 if(!root){
   const result=await tools.exec_command({cmd:"Get-Content -Raw -Encoding utf8 -LiteralPath (Join-Path $HOME '.wealth-investment-path')"});
   if(result.exit_code!==0)throw Error('Specify the application directory');
   root=result.output.trim();
 }
 const run=async cmd=>{const r=await tools.exec_command({cmd,workdir:root});if(r.exit_code!==0)throw Error('Local ledger update failed');return r.output.trim()};
 const get=async(k,p)=>{const r=await tools['mcp__tzzb__'+k](p);if(r.isError)throw Error('MCP read failed');return JSON.parse(r.content[0].text)};
 const file='incoming-'+Date.now()+'.json';
 try{
 const endDate=await run('Get-Date -Format yyyy-MM-dd'),startDate=new Date(Date.parse(endDate)-45*86400000).toISOString().slice(0,10);
 const a=await get('promptAccountSelection',{scope:'all'}),items=[];
 const accounts=JSON.parse(await run('Get-Content -Raw -Encoding utf8 -LiteralPath accounts.local.json'));
 for(const {group,id} of accounts){
 const param={fund_key:'fundKey',manual_id:'manualId',rzrq_fund_key:'rzrqFundKey'}[group];
 if(!param)throw Error('Unsupported account group');
 const ac=a[group].find(x=>x.id===id&&x.param===param);if(!ac)throw Error('Account not available');
 const p={fundKey:'',manualId:'',rzrqFundKey:'',[param]:id},dates={...p,startDate,endDate};
 const pos=await get('queryStockPosition',p),history=await get('queryPnlSummary',{...dates,fundId:'',custId:''});
 let trades=[],pages=1;
 for(let i=1;i<=pages;i++){let m=await get('queryMoneyHistory',{...dates,page:String(i),count:'100'});pages=Number(m.maxPage);if(!Number.isInteger(pages)||pages>100||pages<0)throw Error('Incomplete pages');trades.push(...m.list.map(t=>[t.entryDate,t.opName,t.stockName,t.entryCount,+t.entryMoney,+t.feeTotal]))}
 items.push({id,sync:ac.lastSyncTime||null,total:+pos.totalAsset,cash:+pos.availableFunds,hold:pos.holdings.map(h=>[h.stockCode,h.stockName,+h.holdQuantity,+h.currentPrice,+h.marketValue,+h.holdProfit]),trend:history.netValueTrend.map(t=>[t.time,+t.netAsset,+t.dailyProfitLoss]),trades})}
 const raw=JSON.stringify({from:startDate,items}).replaceAll("'","''");
 for(let i=0;i<raw.length;){let j=Math.min(i+3500,raw.length);while(j<raw.length&&(raw[j-1]==="'"||/[\uD800-\uDBFF]/.test(raw[j-1])))j++;await run((i?'Add':'Set')+"-Content -LiteralPath '"+file+"' -NoNewline -Encoding utf8 -Value '"+raw.slice(i,j)+"'");i=j}
 }catch(e){await run('python sync.py fail');throw e}
 return await run("try { python sync.py update "+file+"; if($LASTEXITCODE -ne 0){throw 'Sync incomplete'} } finally { Remove-Item -LiteralPath '"+file+"' -ErrorAction SilentlyContinue }");
})
