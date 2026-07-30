import React, { useCallback, useEffect, useState } from 'react'
import { Check, Crown, Loader, Sparkles } from 'lucide-react'
import { premiumAPI, walletAPI } from '../services/api'
import './Premium.css'

const formatPrice = (value) => Number(value || 0).toLocaleString('vi-VN')

function Premium() {
  const [plans, setPlans] = useState([])
  const [status, setStatus] = useState(null)
  const [balance, setBalance] = useState(0)
  const [loading, setLoading] = useState(true)
  const [processingId, setProcessingId] = useState(null)
  const [autoRenew, setAutoRenew] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [plansResult, statusResult, walletResult] = await Promise.all([
        premiumAPI.getPlans(),
        premiumAPI.getStatus(),
        walletAPI.get()
      ])
      if (!plansResult.success) throw new Error(plansResult.message || 'Không thể tải gói Premium')
      setPlans(plansResult.plans || [])
      setStatus(statusResult)
      setBalance(walletResult.wallet?.Balance || 0)
    } catch (err) {
      setError(err.message || 'Không thể tải dữ liệu Premium')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const subscribe = async (plan) => {
    const coinPrice = Math.ceil(Number(plan.Price) / 1000)
    const renewalNote = autoRenew ? ' Gói sẽ tự động gia hạn bằng số dư ví.' : ''
    if (!window.confirm(`Đăng ký ${plan.Name} với ${formatPrice(coinPrice)} coin?${renewalNote}`)) return
    setProcessingId(plan.PlanId)
    setError('')
    setMessage('')
    try {
      const result = await premiumAPI.subscribe(plan.PlanId, autoRenew)
      if (!result.success) throw new Error(result.message)
      setMessage(result.message)
      await load()
    } catch (err) {
      setError(err.message || 'Không thể đăng ký gói')
    } finally {
      setProcessingId(null)
    }
  }

  const cancelRenew = async () => {
    setError('')
    setMessage('')
    try {
      const result = await premiumAPI.cancelAutoRenew()
      if (!result.success) throw new Error(result.message)
      setMessage(result.message)
      await load()
    } catch (err) {
      setError(err.message || 'Không thể hủy gia hạn')
    }
  }

  if (loading && !status) {
    return <div className="premium-loading"><Loader className="spinner" /> Đang tải...</div>
  }

  return (
    <main className="premium-page">
      <header className="premium-hero">
        <Crown size={44} />
        <p>Galaxy Chicken Premium</p>
        <h1>Mở khóa trải nghiệm tốt hơn</h1>
        <span>Số dư hiện tại: {formatPrice(balance)} coin</span>
      </header>

      {error && <div className="premium-alert premium-error">{error}</div>}
      {message && <div className="premium-alert premium-success">{message}</div>}

      {status?.isPremium && (
        <section className="premium-current">
          <div>
            <Sparkles size={22} />
            <div>
              <strong>{status.subscription.PlanName}</strong>
              <span>Còn {status.subscription.daysRemaining} ngày</span>
            </div>
          </div>
          {status.subscription.AutoRenew && (
            <button onClick={cancelRenew}>Hủy tự động gia hạn</button>
          )}
        </section>
      )}

      <label className="premium-renew-option">
        <input
          type="checkbox"
          checked={autoRenew}
          onChange={(event) => setAutoRenew(event.target.checked)}
        />
        Tự động gia hạn bằng số dư ví khi gói hết hạn
      </label>

      <section className="premium-plans">
        {plans.map((plan) => {
          const coinPrice = Math.ceil(Number(plan.Price) / 1000)
          return (
            <article key={plan.PlanId} className="premium-plan">
              <h2>{plan.Name}</h2>
              <p>{plan.Description}</p>
              <div className="premium-price">
                <strong>{formatPrice(coinPrice)}</strong>
                <span>coin / {plan.Duration} ngày</span>
              </div>
              <ul>
                {(plan.Features || []).map((feature) => (
                  <li key={feature}><Check size={17} /> {feature.replaceAll('_', ' ')}</li>
                ))}
              </ul>
              <button
                onClick={() => subscribe(plan)}
                disabled={processingId !== null || Number(balance) < coinPrice}
              >
                {processingId === plan.PlanId ? 'Đang xử lý...' :
                  Number(balance) < coinPrice ? 'Không đủ coin' : 'Đăng ký'}
              </button>
            </article>
          )
        })}
      </section>
    </main>
  )
}

export default Premium
