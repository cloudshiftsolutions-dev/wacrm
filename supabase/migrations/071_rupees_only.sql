-- 071: This deployment trades only in Indian rupees.
--
-- The app now shows every amount in ₹ (src/lib/currency.ts). This
-- migration makes the stored data agree, so reports, exports and the
-- public API stop reporting "USD" for what were always rupee amounts.
--
-- Amounts are NOT converted: deals saved as "USD" came from the old
-- column default, and their numbers were entered in rupees.

ALTER TABLE deals ALTER COLUMN currency SET DEFAULT 'INR';
ALTER TABLE accounts ALTER COLUMN default_currency SET DEFAULT 'INR';

UPDATE deals SET currency = 'INR' WHERE currency IS DISTINCT FROM 'INR';
UPDATE accounts SET default_currency = 'INR' WHERE default_currency <> 'INR';
