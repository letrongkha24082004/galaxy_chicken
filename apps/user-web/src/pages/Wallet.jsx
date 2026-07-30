import React, { useCallback, useEffect, useState } from 'react'
import { ArrowDownToLine, ArrowUpFromLine, Coins, Loader, RefreshCw } from 'lucide-react'
import { walletAPI } from '../services/api'
import './Wallet.css'

const formatCoins = (value) => Number(value || 0).toLocaleString('vi-VN', {
  maximumFractionDigits: 2
})

const formatDate = (value) => new Intl.DateTimeFormat('vi-VN', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'Asia/Ho_Chi_Minh'
}).format(new Date(value))

function Wallet() {
  const [wallet, setWallet] = useState(null)
  const [capabilities, setCapabilities] = useState({ demoDeposits: false, payouts: false })
  const [transactions, setTransactions] = useState([])
  const [loading, setLoading] = useState(true)
  const [processing, setProcessing] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [depositAmount, setDepositAmount] = useState('10000')
  const [payout, setPayout] = useState({
    amount: '',
    bankName: '',
    bankAccount: '',
    accountHolder: ''
  })

  const loadWallet = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [walletResult, historyResult] = await Promise.all([
        walletAPI.get(),
        walletAPI.getTransactions(1)
      ])
      if (!walletResult.success) throw new Error(walletResult.message || 'Không thể tải ví')
      setWallet(walletResult.wallet)
      setCapabilities(walletResult.capabilities || { demoDeposits: false, payouts: false })
      setTransactions(historyResult.transactions || [])
    } catch (err) {
      setError(err.message || 'Không thể tải dữ liệu ví')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadWallet()
  }, [loadWallet])

  const handleDeposit = async (event) => {
    event.preventDefault()
    setProcessing(true)
    setError('')
    setMessage('')
    try {
      const result = await walletAPI.deposit(Number(depositAmount), 'demo')
      if (!result.success) throw new Error(result.message)
      setMessage(result.message)
      await loadWallet()
    } catch (err) {
      setError(err.message || 'Không thể nạp coin')
    } finally {
      setProcessing(false)
    }
  }

  const handlePayout = async (event) => {
    event.preventDefault()
    setProcessing(true)
    setError('')
    setMessage('')
    try {
      const result = await walletAPI.requestPayout(
        Number(payout.amount),
        payout.bankName,
        payout.bankAccount,
        payout.accountHolder
      )
      if (!result.success) throw new Error(result.message)
      setMessage(result.message)
      setPayout({ amount: '', bankName: '', bankAccount: '', accountHolder: '' })
      await loadWallet()
    } catch (err) {
      setError(err.message || 'Không thể gửi yêu cầu rút tiền')
    } finally {
      setProcessing(false)
    }
  }

  if (loading && !wallet) {
    return <div className="wallet-loading"><Loader className="spinner" /> Đang tải ví...</div>
  }

  return (
    <main className="wallet-page">
      <header className="wallet-header">
        <div>
          <p className="wallet-eyebrow">Tài chính cá nhân</p>
          <h1>Ví Galaxy</h1>
        </div>
        <button className="wallet-refresh" onClick={loadWallet} aria-label="Tải lại">
          <RefreshCw size={18} />
        </button>
      </header>

      {error && <div className="wallet-alert wallet-alert-error">{error}</div>}
      {message && <div className="wallet-alert wallet-alert-success">{message}</div>}

      <section className="wallet-summary">
        <div className="wallet-balance-card">
          <Coins size={36} />
          <span>Số dư khả dụng</span>
          <strong>{formatCoins(wallet?.Balance)} coin</strong>
        </div>
        <div className="wallet-metric">
          <span>Đang chờ rút</span>
          <strong>{formatCoins(wallet?.PendingBalance)} coin</strong>
        </div>
        <div className="wallet-metric">
          <span>Đã kiếm được</span>
          <strong>{formatCoins(wallet?.TotalEarned)} coin</strong>
        </div>
        <div className="wallet-metric">
          <span>Đã chi tiêu</span>
          <strong>{formatCoins(wallet?.TotalSpent)} coin</strong>
        </div>
      </section>

      <section className="wallet-actions">
        {capabilities.demoDeposits ? (
          <form className="wallet-panel" onSubmit={handleDeposit}>
          <div className="wallet-panel-title">
            <ArrowDownToLine size={22} />
            <div>
              <h2>Nạp coin</h2>
              <p>Chế độ thử nghiệm local: 1 coin = 1.000đ.</p>
            </div>
          </div>
          <label>
            Số tiền (VNĐ)
            <input
              type="number"
              min="10000"
              max="100000000"
              step="1000"
              value={depositAmount}
              onChange={(event) => setDepositAmount(event.target.value)}
              required
            />
          </label>
          <button type="submit" disabled={processing}>Nạp thử</button>
          </form>
        ) : (
          <section className="wallet-panel">
            <div className="wallet-panel-title">
              <ArrowDownToLine size={22} />
              <div>
                <h2>Nạp coin</h2>
                <p>Tính năng nạp tiền sẽ mở khi cổng thanh toán được cấu hình.</p>
              </div>
            </div>
          </section>
        )}

        {capabilities.payouts && <form className="wallet-panel" onSubmit={handlePayout}>
          <div className="wallet-panel-title">
            <ArrowUpFromLine size={22} />
            <div>
              <h2>Yêu cầu rút</h2>
              <p>Tối thiểu 100 coin, phí xử lý 5%.</p>
            </div>
          </div>
          <div className="wallet-form-grid">
            <label>
              Số coin
              <input
                type="number"
                min="100"
                step="1"
                value={payout.amount}
                onChange={(event) => setPayout({ ...payout, amount: event.target.value })}
                required
              />
            </label>
            <label>
              Ngân hàng
              <input
                value={payout.bankName}
                onChange={(event) => setPayout({ ...payout, bankName: event.target.value })}
                required
              />
            </label>
            <label>
              Số tài khoản
              <input
                value={payout.bankAccount}
                onChange={(event) => setPayout({ ...payout, bankAccount: event.target.value })}
                required
              />
            </label>
            <label>
              Chủ tài khoản
              <input
                value={payout.accountHolder}
                onChange={(event) => setPayout({ ...payout, accountHolder: event.target.value })}
                required
              />
            </label>
          </div>
          <button type="submit" disabled={processing}>Gửi yêu cầu</button>
        </form>}
      </section>

      <section className="wallet-panel wallet-history">
        <h2>Lịch sử giao dịch</h2>
        {transactions.length === 0 ? (
          <p className="wallet-empty">Chưa có giao dịch.</p>
        ) : (
          <div className="wallet-transactions">
            {transactions.map((transaction) => (
              <article key={transaction.TransactionId}>
                <div>
                  <strong>{transaction.Description || transaction.Type}</strong>
                  <span>{formatDate(transaction.CreatedAt)} · {transaction.Status}</span>
                </div>
                <b className={Number(transaction.Amount) >= 0 ? 'positive' : 'negative'}>
                  {Number(transaction.Amount) >= 0 ? '+' : ''}{formatCoins(transaction.Amount)}
                </b>
              </article>
            ))}
          </div>
        )}
      </section>
    </main>
  )
}

export default Wallet
