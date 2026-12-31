"""Regression checks using a disposable database and fictional accounts."""
import sqlite3
import sys
import tempfile
from contextlib import closing
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'outputs' / 'WealthInvestment'))
import app, phone, sync


def check():
    with tempfile.TemporaryDirectory() as folder, patch.object(app, 'DB', Path(folder) / 'test.sqlite'):
        app.init()
        with closing(sqlite3.connect(app.DB)) as connection:
            _, ledger = app.load(connection)
            assert ledger['accounts'] == ledger['stocks'] == []
        today = sync.today()
        account = dict(id='demo', group='fund_key', name='Demo')
        item = dict(id='demo', sync=sync.now(), total=100, cash=100, hold=[],
                    trend=[[today.replace('-', ''), 100, 0]], trades=[])
        packet = {'from': today, 'items': [item]}
        with patch.object(sync, 'configured_accounts', return_value={'demo': account}):
            assert sync.apply(app.DB, packet)['ok']
            assert sync.apply(app.DB, packet)['rev'] == 2
            assert not sync.apply(app.DB, {'from': today, 'items': []})['ok']
        with closing(sqlite3.connect(app.DB)) as connection, connection:
            _, ledger = app.load(connection)
            assert ledger['stocks'][0]['total'] == 100
            ledger['accounts'].append(dict(id='bank', type='储蓄', active=True, born=today,
                                           amount=100, name='Bank', cur='CNY'))
            app.put(connection, ledger, 'test')
        from nacl.secret import SecretBox
        import base64
        cloud = Path(folder) / 'Scriptable'
        cloud.mkdir()
        phone.configure(app.DB, dict(action='enable', folder=str(cloud)))
        box = SecretBox(base64.b64decode(phone.configure(app.DB, dict(action='key'))['key']))
        entry = dict(id='a'*32, account='bank', name='Bank', cur='CNY', date=today,
                     kind='entry', type='支出', cents=1234, cat="test", memo="")
        target = cloud / 'WealthData'
        (target / ('tx-' + entry['id'] + '.txt')).write_text(phone.pack(box, entry))
        phone.cycle(app.DB)
        phone.cycle(app.DB)
        snapshot = phone.unpack(box, max(target.glob('wi-*.txt')).read_text())
        assert snapshot['accounts'][0]['amount'] == 87.66
        assert snapshot['ack'][entry['id']] == '已入账'
        assert len(snapshot['events']) == 1


if __name__ == '__main__':
    check()
    print('PASS')
