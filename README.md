# Wealth&Investment

**在电脑上看清资产全貌，在 iPhone 上记下每一笔收支。**

Wealth&Investment 是一款本地优先的个人资产管理工具。把人民币和港币账户、定期存款、基金与证券放到同一张看板里，既能看这个月花了多少钱，也能追踪资产变化和证券盈亏。

Windows 电脑保存主账本。日常记账可独立使用，iPhone、同花顺和联网汇率均按需接入。应用只记录和展示数据，不会向银行或券商发起交易。

![资产总览，使用虚构账户展示趋势、分布和盈亏日历](preview.png)

*预览使用虚构数据。首次启动会创建空账本。*

[快速开始](#快速开始) · [日常操作](#日常操作) · [iPhone 记账](#iphone-记账) · [同花顺接入](#同花顺接入) · [备份与升级](#备份与升级)

## 快速开始

已在 Windows、Python 3.13 和 Edge 上验证。请安装 Python 并将 python 和 pythonw 加入 PATH。在 PowerShell 中运行以下命令。也可以下载 ZIP，解压后直接在项目目录执行最后两行。

~~~powershell
git clone https://github.com/AlanZheng-602/Wealth-and-Investment.git
cd Wealth-and-Investment
python -m pip install --target outputs/WealthInvestment/vendor -r requirements.txt
python outputs/WealthInvestment/app.py
~~~

浏览器会打开 [本机账本](http://127.0.0.1:18761/)。以后双击 [Wealth&Investment.cmd](outputs/Wealth%26Investment.cmd) 即可启动。要创建桌面图标，右键启动文件，选择「发送到 → 桌面快捷方式」，在快捷方式属性中选择 [应用图标](outputs/WealthInvestment/WealthInvestment.ico)。

1. 打开「汇率与数据」，刷新日参考价或手动输入 1 港币可兑换的人民币金额。初始汇率仅供占位。
2. 在「我的账户 → 新增账户」选择储蓄，填写名称、币种和当前余额。用同样的方法添加现金和基金。
3. 试着记录下一笔实际消费。打开「资金流水」核对分类和金额，再回到首页检查余额与本月收支。

已有旧版 JSON 备份的用户可先从「汇率与数据 → 导入 V1 / V2 备份」迁移。导入会替换当前账本，请提前备份。

## 日常操作

| 页面 | 可以做什么 |
| --- | --- |
| 资产总览 | 切换 CNY / HKD，查看资产趋势、币种与类别分布、账户排名、月度盈亏和证券盈亏日历。分享屏幕前可隐藏金额。 |
| 我的账户 | 管理储蓄、现金与基金，记录收入、支出、转账和换汇。对账时可校准余额。 |
| 资金流水 | 按账户、日期、类型或备注筛选，导出 CSV。撤销需从涉及账户的最近一笔操作开始。 |
| 储蓄管理 | 登记定期存款，查看期限和到期提醒，处理到期资金。 |
| 基金管理 | 记录申购、赎回、分红及在途款，更新份额和净值，管理定投计划。 |
| 证券持仓 | 查看持仓市值、浮动盈亏、现金与交易明细，核对上游同步时间。 |
| 汇率与数据 | 设置汇率、查看同步结果、配对手机、导出备份和恢复历史版本。 |

**怎样避免重复记账？** 假设从储蓄卡取出 500 元，选择「转账」，从储蓄转入现金。随后用现金买了 30 元午餐，只在现金账户记 30 元支出。内部转账、投资本金和余额校准不计入日常收支，手续费单独计入支出。

**怎样看收益？** 总资产趋势包含存取款和汇率变化。查看证券投资表现时，请使用证券盈亏日历。服务运行期间按日保留资产快照，同一天更新为最新状态。历史缺口可能使用流水估算。

**怎样更新汇率？** 可手动输入、刷新 Frankfurter 日参考价，或用自己的 Twelve Data API Key 接入每分钟查询的盘中报价。密钥只在当前窗口使用。联网失败会保留原值。

## iPhone 记账

需要 iPhone 上的 Scriptable 和 Windows 版 iCloud。两端使用同一 Apple 账户，开启 iCloud 云盘。

1. 在 iPhone 的 Scriptable 中新建并保存一个临时脚本。等「文件 → iCloud 云盘 → Scriptable」出现在两端。
2. 在 Windows 上将该目录设为始终保留在此设备上。打开电脑端「汇率与数据 → iPhone」，确认识别的是自己的私人目录，再点「开启并生成配对码」。
3. 等待 WealthMobile 出现在 Scriptable 中。首次运行输入配对码，核对总资产和快照时间。配对码请勿发到聊天、Issue 或截图中。
4. 在手机「＋ 记账」中选择支出或收入，填写金额、账户、分类、日期和备注。保存后到「流水」查看回执。手机只支持对现金和储蓄账户记收支。
5. 可选操作。在 iOS「快捷指令」中添加 URL 和「打开 URL」两个操作，地址填入下方内容，运行成功后添加到主屏幕。可用 [WealthIcon.png](outputs/WealthIcon.png) 作为图标。

~~~text
scriptable:///run/WealthMobile
~~~

电脑端每 20 秒检查本机同步目录。手机在前台有待处理记录且不在记账页时也会定期检查。iCloud 传输另有延迟。电脑关机时可查看缓存并暂存记录，电脑恢复运行后再刷新手机。股票与基金显示最近同步的快照。

**手机一直显示待电脑确认怎么办？** 先检查电脑流水，已入账的记录请勿重记。核对两端的 iCloud 目录、电脑服务状态和手机顶部的快照版本与时间。电脑端可点「立即检查」，手机点「刷新」。若显示未入账，先核对余额、账户状态和已有流水日期。

## 同花顺接入

可选。没有连接器也能手动记账。若有兼容的证券 JSON，可在「汇率与数据 → 更新证券快照」导入。证券资产使用人民币口径，港股市值无需再次换算。

自动采集需要具有同花顺投资账本只读 MCP 的 Codex 工具环境。仓库不包含授权或定时任务。

1. 将 [accounts.example.json](outputs/WealthInvestment/accounts.example.json) 复制为同目录的 accounts.local.json。通过已授权连接器查询账户列表，按示例填写每个账户的字符串 ID、名称和所属组。支持 fund_key、manual_id、rzrq_fund_key。只填写需要同步的账户。
2. 先启动一次电脑端建立账本。在已连接 MCP 的工具环境中，读取并检查 [collector.js](outputs/WealthInvestment/collector.js)，调用其中的异步函数，传入 tools 和应用目录的绝对路径。应用目录是 app.py 所在目录。省略路径时从用户主目录的 .wealth-investment-path 读取。普通浏览器和独立 Node 进程没有这些连接器工具。
3. 先手动运行一次，在「汇率与数据」核对同步结果和行情日期，再按需要设置本机定时任务。电脑需保持唤醒，连接器需已授权。页面上的「读取本机最新记录」只读取 SQLite。

采集器查询持仓、盈亏及近期流水。遇到账户不完整、余额不符或行情日期回退时会保留原数据。上游数据更新取决于同花顺账本同步时间。

## 备份与升级

- **日常备份**　在「汇率与数据」导出 JSON，妥善保管明文文件。导出的账本不含全部历史版本、手机配对和同步回执。
- **完整迁移**　先在应用内「退出本地服务」，再将 outputs/WealthInvestment/wealth.sqlite 和已有的 accounts.local.json 备份至私人存储。换机后核对 iCloud 目录和定时任务路径。避免两台电脑同时写入同一手机同步目录。
- **代码更新**　备份并退出服务后，在项目根目录运行下方命令，再双击启动文件。若安装依赖发生变化，请按新版本说明更新。Git 只管理程序，无法恢复个人账本。

~~~powershell
git pull --ff-only
~~~

SQLite 本地文件含明文财务数据和配对信息。请保护 Windows 用户账户和备份。手机交换文件使用 NaCl SecretBox 加密，脚本本身可读。仅使用自己的私人云盘，勿分享配对码、数据库、CSV、快照或真实账本截图。本地服务只监听 127.0.0.1，请勿将端口转发到公网。

## 开发与测试

桌面端由 Python、SQLite 和原生 HTML/CSS/JavaScript 构成。app.py 负责本机服务与历史版本，sync.py 处理证券数据与每日快照，phone.py 处理手机配对、加密和交易去重。手机发布脚本已包含在仓库中，日常使用无需 Node.js。

在项目根目录运行隔离测试，覆盖空账本、证券首次导入、异常数据保护、手机记账去重和回执。

~~~powershell
python work/mobile/test_clean.py
~~~

修改手机版时，编辑 work/mobile 下的 mobile.html 或 runner.js，再重新构建并提交生成的 WealthMobile.js。更新已经配对的手机前先备份旧脚本，仅替换同名脚本，保留 WealthData。

~~~powershell
npm install --prefix work --no-save tweetnacl@1.0.3
python work/mobile/build.py
~~~

手机端使用 [TweetNaCl.js](outputs/WealthInvestment/vendor/TweetNaCl-LICENSE.txt)，电脑端使用 PyNaCl。图标源文件位于 work/icon.py，重新生成图标需安装 Pillow。
