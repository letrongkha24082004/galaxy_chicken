UPDATE PremiumPlans
SET Features = REPLACE(Features, '"verified_badge"', '"premium_badge"')
WHERE Features LIKE '%"verified_badge"%';
GO
