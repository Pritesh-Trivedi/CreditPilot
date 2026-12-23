export type DataSource = 'manual' | 'synthetic';

export type AccountType =
  | 'credit_card'
  | 'credit_line'
  | 'personal_loan'
  | 'home_loan'
  | 'auto_loan'
  | 'education_loan'
  | 'other_installment';

export type AccountStatus = 'open' | 'closed';

export type DataCompleteness = 'complete' | 'partial' | 'missing' | 'not_applicable';

export type ActionStatus = 'pending' | 'user_completed';

export type StrategyName =
  | 'obligations_first'
  | 'debt_avalanche'
  | 'debt_snowball'
  | 'utilization_optimizer';

export interface PaymentHistory {
  window_months?: 12;
  payments_due: number;
  payments_on_time: number;
}

export interface AccountInput {
  account_key: string;
  lender_alias: string;
  account_type: AccountType;
  account_status: AccountStatus;
  opening_date: string;
  outstanding_balance_paise: number;
  credit_limit_paise?: number | null;
  annual_interest_rate_pct?: number | null;
  overdue_amount_paise?: number | null;
  minimum_payment_paise?: number | null;
  emi_paise?: number | null;
  next_payment_due_date?: string | null;
  days_past_due?: number | null;
  date_reported?: string | null;
}

export interface AccountRead extends AccountInput {
  id: number;
  snapshot_id: number;
}

export interface SnapshotInput {
  observation_date: string;
  bureau_name?: string | null;
  bureau_score?: number | null;
  score_observation_date?: string | null;
  monthly_repayment_budget_paise?: number | null;
  enquiries_last_6_months?: number | null;
  payment_history?: PaymentHistory | null;
  accounts: AccountInput[];
}

export interface SnapshotRead extends SnapshotInput {
  id: number;
  profile_id: number;
  source: DataSource;
  accounts: AccountRead[];
}

export interface ProfileCreate {
  display_name: string;
  financial_goal: string;
  initial_snapshot?: SnapshotInput | null;
}

export interface ProfilePatch {
  display_name?: string;
  financial_goal?: string;
}

export interface ProfileRead {
  id: number;
  display_name: string;
  financial_goal: string;
  source: DataSource;
  created_at: string;
}

export interface DemoTemplate {
  template_id: string;
  display_name: string;
  financial_goal: string;
  source: 'synthetic';
  initial_snapshot: SnapshotInput;
}

export interface Factor {
  factor_id: string;
  status: string;
  metrics: Record<string, unknown>;
  explanation: string;
  affected_account_keys: string[];
  data_completeness: DataCompleteness;
}

export interface Analysis {
  snapshot_id: number;
  profile_id: number;
  observation_date: string;
  source: DataSource;
  rule_version: string;
  thresholds: Record<string, number>;
  factors: {
    payment_history: Factor;
    credit_utilization: Factor;
    credit_age: Factor;
    credit_enquiries: Factor;
    credit_mix: Factor;
    data_completeness: Factor;
    [key: string]: Factor;
  };
}

export interface ActionItem {
  action_key: string;
  category: string;
  priority: number;
  title: string;
  explanation: string;
  evidence: Record<string, unknown>;
  suggested_action: string;
  target_amount_paise: number | null;
  timeframe: string;
  affected_account_keys: string[];
  status: ActionStatus;
  completed_at: string | null;
  financially_verified: false;
  research_reference: string;
}

export interface ActionCapacity {
  monthly_budget_paise?: number | null;
  contractual_lower_bound_paise?: number;
  with_targets_lower_bound_paise?: number;
  contractual_shortfall_at_least_paise?: number | null;
  with_targets_shortfall_at_least_paise?: number | null;
  payment_data_issues?: string[];
  basis?: string;
  [key: string]: unknown;
}

export interface ActionPlan {
  snapshot_id: number;
  profile_id: number;
  source: DataSource;
  financial_goal: string;
  capacity: ActionCapacity;
  actions: ActionItem[];
}

export interface Allocation {
  account_key: string;
  before_balance_paise: number;
  after_balance_paise: number;
  reported_overdue_paise: number | null;
  days_past_due: number | null;
  next_payment_due_date: string | null;
  due_in_window: boolean;
  upcoming_payment_paise: number | null;
  known_obligation_paise: number;
  contractual_payment_paise: number;
  discretionary_payment_paise: number;
  remaining_known_obligation_paise: number;
  monthly_interest_reduction_paise: number | null;
}

export interface UtilizationView {
  individual_percent: Record<string, number | null>;
  aggregate_percent: number | null;
  maximum_percent: number | null;
  covered_count: number;
  eligible_count: number;
}

export interface Strategy {
  strategy: StrategyName;
  explanation: string;
  conditional: boolean;
  limitations: string[];
  allocations: Allocation[];
  contractual_payment_paise: number;
  discretionary_payment_paise: number;
  allocated_paise: number;
  unallocated_paise: number;
  remaining_known_obligations_paise: number;
  budget_shortfall_paise: number;
  before_utilization: UtilizationView;
  after_utilization: UtilizationView;
  estimated_monthly_interest_reduction_paise: number | null;
  missing_apr_keys: string[];
  hypothetically_cleared_keys: string[];
}

export interface Comparison {
  profile_id: number;
  snapshot_id: number;
  source: DataSource;
  observation_date: string;
  budget_paise: number;
  horizon_days: number;
  assessment: 'shortfall' | 'conditional' | 'known_obligations_covered';
  known_contractual_obligations_paise: number;
  budget_shortfall_paise: number;
  discretionary_capacity_paise: number;
  potentially_overlapping_keys: string[];
  obligation_data_issues: string[];
  guidance: string;
  assumptions: string[];
  strategies: Strategy[];
}

export interface Milestone {
  day: 30 | 60 | 90;
  review_date: string;
  target: string;
  suggested_actions: string[];
  depends_on: string[];
  review_checkpoint: string;
  linked_action_keys: string[];
}

export interface Roadmap {
  profile_id: number;
  snapshot_id: number;
  source: DataSource;
  observation_date: string;
  financial_goal: string;
  budget_paise: number | null;
  contractual_lower_bound_paise: number;
  shortfall_at_least_paise: number | null;
  recommendations: ActionItem[];
  selected_strategy: StrategyName | null;
  milestones: Milestone[];
}

export interface BalanceChange {
  account_key: string;
  before_balance_paise: number;
  repayment_paise: number;
  after_balance_paise: number;
  monthly_interest_reduction_paise: number | null;
}

export interface UtilizationSimulation {
  profile_id: number;
  snapshot_id: number;
  source: DataSource;
  observation_date: string;
  budget_paise: number | null;
  known_contractual_reserve_paise: number;
  discretionary_capacity_paise: number | null;
  total_custom_repayment_paise: number;
  balances: BalanceChange[];
  before_utilization: UtilizationView;
  after_utilization: UtilizationView;
  monthly_interest_reduction_paise: number | null;
  missing_apr_keys: string[];
  limitations: string[];
}

export interface LoanRequest {
  principal_paise: number;
  current_annual_rate_pct: string;
  alternative_annual_rate_pct: string;
  tenure_months: number;
  switching_cost_paise?: number;
  processing_cost_paise?: number;
}

export interface Instalment {
  month: number;
  opening_balance_paise: number;
  payment_paise: number;
  interest_paise: number;
  principal_paise: number;
  closing_balance_paise: number;
}

export interface LoanTerms {
  annual_rate_pct: string;
  emi_paise: number;
  total_interest_paise: number;
  total_repayment_paise: number;
  schedule: Instalment[];
}

export interface LoanComparison {
  principal_paise: number;
  tenure_months: number;
  current: LoanTerms;
  alternative: LoanTerms;
  upfront_cost_paise: number;
  alternative_total_outlay_paise: number;
  monthly_emi_difference_paise: number;
  gross_interest_savings_paise: number;
  net_savings_paise: number;
  break_even_month: number | null;
  assumptions: string[];
}

export interface FieldError {
  location: (string | number)[];
  message: string;
}

export interface ApiErrorDetail {
  code: string;
  message: string;
  fields?: FieldError[] | null;
}

export type AppPage =
  | 'overview'
  | 'health'
  | 'improve'
  | 'repayment_lab'
  | 'loans'
  | 'journey'
  | 'profiles'
  | 'onboarding';

export interface ConversationTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface AssistantStatus {
  ai_enabled: boolean;
  provider_configured: boolean;
  model: string;
  mode_for_demo: 'groq' | 'deterministic';
  manual_consent_required: true;
  public_demo_mode: boolean;
}

export interface AssistantRequest {
  question: string;
  snapshot_id?: number | null;
  current_page: AppPage;
  selected_strategy?: StrategyName | null;
  scenario_budget_paise?: number | null;
  scenario_horizon_days?: number;
  custom_repayments_paise?: Record<string, number> | null;
  loan_scenario?: LoanRequest | null;
  history?: ConversationTurn[];
  external_ai_consent?: boolean;
}

export interface EvidenceItem {
  id: string;
  label: string;
  value: string;
  route: string;
}

export interface SuggestedLink {
  title: string;
  route: string;
  reason: string;
}

export interface AssistantResponse {
  mode: 'groq' | 'deterministic';
  fallback_reason: string | null;
  model: string | null;
  privacy_notice: string;
  snapshot_id: number | null;
  observation_date: string | null;
  source: DataSource;
  answer: string;
  evidence_items: EvidenceItem[];
  supporting_evidence_ids: string[];
  suggested_next_actions: SuggestedLink[];
  follow_up_questions: string[];
  limitations: string[];
}
