-- 0029 — billing_cycle.contracted_revenue_{micros,currency} (P15.17,
-- ADR-0036 "contracted_revenue" decision).
--
-- VYRA ships with no payment gateway (ADR-0029, unchanged). Contribution
-- (provider-cost-ledger.md §1: "contribution = revenue - provider_costs -
-- allocable_infrastructure") has no revenue figure anywhere in the schema —
-- `subscription.payment_status` is a manual administrative fact about
-- collection, not a price, and treating it as one would be exactly the
-- "silently invented financial semantics" ADR-0036 forbids.
--
-- This is the one new persisted commercial fact ADR-0036 authorizes:
-- a manually-entered, optional, per-cycle contracted revenue figure. NULL
-- means "unknown", not zero — the same GATE-COST01 convention
-- `provider_cost_entry.amount_micros` already uses.

ALTER TABLE billing_cycle
  ADD COLUMN contracted_revenue_micros   bigint,
  ADD COLUMN contracted_revenue_currency text;

ALTER TABLE billing_cycle
  ADD CONSTRAINT billing_cycle_contracted_revenue_currency_len
    CHECK (contracted_revenue_currency IS NULL OR char_length(contracted_revenue_currency) = 3),
  ADD CONSTRAINT billing_cycle_contracted_revenue_nonnegative
    CHECK (contracted_revenue_micros IS NULL OR contracted_revenue_micros >= 0),
  -- Both set or both null — an amount with no currency (or vice versa) is
  -- not a legitimate "unknown" state, it is a malformed one.
  ADD CONSTRAINT billing_cycle_contracted_revenue_paired
    CHECK ((contracted_revenue_micros IS NULL) = (contracted_revenue_currency IS NULL));
