-------------------------- MODULE G7TLC --------------------------
(***************************************************************************)
(* G7-TLC: independent finite-state cross-check of the G7 aggregation      *)
(* conclusions for FER v0.2.3.3.11, encoded directly from the pinned       *)
(* contract text (§10.1 step 7, §11, §11.0, §11.3) and the owner-selected  *)
(* D7-A2 overlay.                                                          *)
(*                                                                         *)
(* This is NOT a translation of audits/g7/model/g7_model.py.  Each rule    *)
(* below is written from the clause wording:                               *)
(*   L1 Step7Literal  = §10.1 step 7, branch order as printed               *)
(*   L2 Step7D7A2     = D7-A2: O-01 N/A neutral only in the all-PASS        *)
(*                      condition, guarded by a complete inventory         *)
(*   L3 S110          = §11.0 admission-level aggregation                   *)
(*   L4 ReportValid   = §10.1 step 8 boundary over a serialized report     *)
(*                                                                         *)
(* A state is a canonical sequence of execution-scope outcomes in §11      *)
(* inventory order; cleanup/1 is modeled separately and appended only for  *)
(* the cleanup-separation checks.  The state space is the finite product    *)
(* of per-check outcome domains documented in G7-TRACEABILITY.md.  It is   *)
(* an OVER-APPROXIMATION of the true source-reachable set: abstract        *)
(* outcome labels, no concrete bytes.  TLC exhaustively checks every state *)
(* of that product, so any universal conclusion below is sound a          *)
(* fortiori for the true reachable subset; an existential witness is only *)
(* as good as the domain justification.                                     *)
(***************************************************************************)

EXTENDS Naturals, Sequences, FiniteSets, TLC

CONSTANT Semantics
ASSUME Semantics ∈ {"literal", "d7a2"}

\* ---------------------------------------------------------------------------
\* Source vocabulary (pinned contract §11 inventory)
\* ---------------------------------------------------------------------------

\* Context admission classification: the three-valued wire field (§2.1
\* SA-08, §11.0).  Mid-verification mutation is a SEPARATE abort scenario,
\* not a fourth admission status.  ScenarioSet unions them for the internal
\* state label only; it is NOT a wire enum, and no report carries MUTATION.
AdmissionSet == {"ADMITTED", "ADMISSION_INCOMPLETE", "ADMISSION_FAIL"}
MutationScenario == "MUTATION"
ScenarioSet == AdmissionSet ∪ {MutationScenario}

ExecChecks ==
  <<"contract/1", "request-binding/1", "task-binding/1", "placement/1",
    "input-digest/1", "egress-policy/1", "lifecycle/1", "producer-claims/1",
    "output-digest/1", "output-limit/1", "capabilities/1">>

ExecCheckSet == {ExecChecks[i] : i ∈ 1..Len(ExecChecks)}
CleanupCheck == "cleanup/1"

IncompleteClass == {"INCOMPLETE", "UNSUPPORTED", "NOT_EVALUATED"}
ExecOutcomeSet ==
  {"PASS", "FAIL", "INCOMPLETE", "UNSUPPORTED", "NOT_EVALUATED", "NOT_APPLICABLE"}
CleanupOutcomeSet == {"PASS", "INCOMPLETE", "FAIL"}
VerdictSet == {"PASS", "FAIL", "INCOMPLETE"}
CleanupVerdictSet == {"confirmed", "unknown", "failed"}

\* §11.0 rows with no context-dependent predicate.
FullyIndependent ==
  {"contract/1", "request-binding/1", "task-binding/1", "placement/1",
   "input-digest/1", "egress-policy/1", "lifecycle/1", "producer-claims/1"}

\* ---------------------------------------------------------------------------
\* Finite per-admission outcome domains (over-approximation, see README)
\* ---------------------------------------------------------------------------

OutcomeDomain(a, c) ==
  IF a = MutationScenario THEN {"FAIL"}
  ELSE IF c ∈ FullyIndependent THEN {"PASS", "FAIL"}
  ELSE IF c = "output-digest/1" THEN
    IF a = "ADMISSION_INCOMPLETE"
    THEN {"FAIL", "INCOMPLETE", "NOT_APPLICABLE"}
    ELSE {"PASS", "FAIL", "INCOMPLETE", "NOT_EVALUATED", "NOT_APPLICABLE"}
  ELSE IF c ∈ {"output-limit/1", "capabilities/1"} THEN
    IF a = "ADMITTED" THEN {"PASS", "FAIL", "INCOMPLETE"}
    ELSE IF a = "ADMISSION_INCOMPLETE" THEN {"FAIL", "INCOMPLETE"}
    ELSE {"FAIL"}
  ELSE IF c = CleanupCheck THEN
    IF a = "ADMITTED" THEN {"PASS", "INCOMPLETE", "FAIL"}
    ELSE IF a = "ADMISSION_INCOMPLETE" THEN {"INCOMPLETE", "FAIL"}
    ELSE {"FAIL"}
  ELSE {}

\* Every execution-scope outcome sequence for one admission status, in
\* inventory order.  Dependent product built one check at a time.
RECURSIVE OutcomeFunctions(_, _)
OutcomeFunctions(ids, a) ==
  IF ids = <<>>
  THEN { <<>> }
  ELSE LET c    == Head(ids)
           rest == OutcomeFunctions(Tail(ids), a)
       IN { <<o>> \o s : s ∈ rest, o ∈ OutcomeDomain(a, c) }

\* ---------------------------------------------------------------------------
\* The model: one state is one complete execution-scope snapshot
\* ---------------------------------------------------------------------------

VARIABLES admission, oc
vars == <<admission, oc>>

\* `admission` is the internal scenario label (three admission classifications
\* plus the separate mutation abort), not the wire admission field.
Init ==
  ∧ admission ∈ ScenarioSet
  ∧ oc ∈ OutcomeFunctions(ExecChecks, admission)

Next == UNCHANGED vars

\* ---------------------------------------------------------------------------
\* Evaluation helpers
\* ---------------------------------------------------------------------------

Index(c) == CHOOSE i ∈ 1..Len(ExecChecks) : ExecChecks[i] = c

At(f, c) == IF Index(c) ≤ Len(f) THEN f[Index(c)] ELSE "MISSING"

\* Execution prefix: drops a trailing cleanup/1 (or anything past the 11th).
ExecPrefix(f) ==
  SubSeq(f, 1, IF Len(f) ≤ Len(ExecChecks) THEN Len(f) ELSE Len(ExecChecks))

ExecScope(f) == {ExecChecks[i] : i ∈ 1..Len(ExecPrefix(f))}

FailIndexes(f) == {i ∈ 1..Len(ExecPrefix(f)) : f[i] = "FAIL"}
IncompleteIndexes(f) == {i ∈ 1..Len(ExecPrefix(f)) : f[i] ∈ IncompleteClass}

FailSet(f) == {ExecChecks[i] : i ∈ FailIndexes(f)}
IncompleteSet(f) == {ExecChecks[i] : i ∈ IncompleteIndexes(f)}
NaSet(f) ==
  {ExecChecks[i] : i ∈ {j ∈ 1..Len(ExecPrefix(f)) : f[j] = "NOT_APPLICABLE"}}

\* ---------------------------------------------------------------------------
\* L1: literal §10.1 step 7 (pinned text; execution scope only)
\* ---------------------------------------------------------------------------

Step7Literal(f, a) ==
  IF FailSet(f) ≠ {}
  THEN "FAIL"
  ELSE IF IncompleteSet(f) ≠ {}
  THEN "INCOMPLETE"
  ELSE IF a = "ADMITTED" ∧ ∀ i ∈ 1..Len(ExecPrefix(f)) : f[i] = "PASS"
  THEN "PASS"
  ELSE "UNDEFINED"    \* no branch matches: the W1-O01 gap

\* ---------------------------------------------------------------------------
\* L2: owner-selected D7-A2 overlay (non-normative, G6 #21)
\* ---------------------------------------------------------------------------

\* N/A is neutral only inside the all-checks-PASS condition; the check-level
\* outcome stays NOT_APPLICABLE (nothing here rewrites f).  The overlay is
\* guarded by the complete 11-check inventory, so it cannot launder an
\* invalid/empty inventory into PASS.
Step7D7A2(f, a) ==
  IF FailSet(f) ≠ {}
  THEN "FAIL"
  ELSE IF IncompleteSet(f) ≠ {}
  THEN "INCOMPLETE"
  ELSE IF a = "ADMITTED"
       ∧ Len(ExecPrefix(f)) = Len(ExecChecks)
       ∧ ∀ c ∈ ExecCheckSet :
           At(f, c) = "PASS" ∨ (c = "output-digest/1" ∧ At(f, c) = "NOT_APPLICABLE")
  THEN "PASS"
  ELSE "UNDEFINED"

Step7(f, a) ==
  IF Semantics = "literal" THEN Step7Literal(f, a) ELSE Step7D7A2(f, a)

\* ---------------------------------------------------------------------------
\* L3: §11.0 admission-level aggregation (execution scope; cleanup separate)
\* ---------------------------------------------------------------------------

S110(f, a) ==
  IF a = "ADMITTED"
  THEN "NOT_DEFINED"    \* §11.0 defines no separate admitted aggregate
  ELSE IF a = "ADMISSION_INCOMPLETE"
  THEN IF FailSet(f) ≠ {} THEN "FAIL" ELSE "INCOMPLETE"
  ELSE "FAIL"          \* ADMISSION_FAIL, and the mutation abort

\* ---------------------------------------------------------------------------
\* L4: serialization boundary (§10.1 step 8)
\* ---------------------------------------------------------------------------

ExecSeqs == [1..Len(ExecChecks) -> ExecOutcomeSet]

CleanupMap(o) ==
  CASE o = "PASS"       -> "confirmed"
    [] o = "INCOMPLETE" -> "unknown"
    [] o = "FAIL"       -> "failed"
    [] OTHER           -> "UNDEFINED"

OD(r) == At(r.oc, "output-digest/1")

\* ABSTRACT consistency predicate for the §10.1 step-8 boundary, not a
\* complete implementation of it.  It checks: verdict is the pipeline result
\* (so UNDEFINED has no wire member), cleanupVerdict is the evaluated cleanup
\* mapping, no PASS or confirmed cleanup without admitted context, N/A only on
\* output-digest/1, and O-01 for an N/A output-digest/1.
\*
\* Deliberately NOT modeled on the wire (covered by the G7 Python ADV cases,
\* G7-C3, not by TLC): the 12-element serialized inventory (11 execution checks
\* + cleanup/1) as an array, per-check scope metadata, duplicate/unknown check
\* IDs, mandatory limitations, canonicalization, and reportDigest.
\* Reports carry one of the three admission classifications; the mutation
\* abort is checked by MutationAbort, not as a wire report.
ReportValid(r, o01) ==
  ∧ r.admission ∈ AdmissionSet
  ∧ r.oc ∈ ExecSeqs
  ∧ r.cleanup ∈ CleanupOutcomeSet
  ∧ r.cleanupVerdict ∈ CleanupVerdictSet
  ∧ r.verdict ∈ VerdictSet
  ∧ r.cleanupVerdict = CleanupMap(r.cleanup)
  ∧ Step7(r.oc, r.admission) ∈ VerdictSet
  ∧ r.verdict = Step7(r.oc, r.admission)
  ∧ (r.admission ≠ "ADMITTED" ⇒ r.verdict ≠ "PASS")
  ∧ (r.admission ≠ "ADMITTED" ⇒ r.cleanupVerdict ≠ "confirmed")
  ∧ (∀ c ∈ ExecCheckSet : At(r.oc, c) = "NOT_APPLICABLE" ⇒ c = "output-digest/1")
  ∧ (OD(r) = "NOT_APPLICABLE" ⇒ o01)

Report(a, f, cl, cv, v) ==
  [admission |-> a, oc |-> f, cleanup |-> cl, cleanupVerdict |-> cv, verdict |-> v]

\* ---------------------------------------------------------------------------
\* Named properties
\* ---------------------------------------------------------------------------

\* W1-O01: admitted, output-digest/1 N/A under O-01, every other check PASS.
W1O01(f, a) ==
  ∧ a = "ADMITTED"
  ∧ ExecScope(f) = ExecCheckSet
  ∧ At(f, "output-digest/1") = "NOT_APPLICABLE"
  ∧ ∀ c ∈ ExecCheckSet : c = "output-digest/1" ∨ At(f, c) = "PASS"

InventoryExact ==
  ∧ oc ∈ ExecSeqs
  ∧ Len(ExecChecks) = 11
  ∧ ∀ i, j ∈ 1..Len(ExecChecks) : i ≠ j ⇒ ExecChecks[i] ≠ ExecChecks[j]

\* Step 7 alone is vacuous on an empty inventory (documented hazard, CP-10);
\* the serialization boundary rejects every report with an empty inventory.
EmptyFn == <<>>
NoVacuousPass ==
  ∧ Step7Literal(EmptyFn, "ADMITTED") = "PASS"
  ∧ ∀ a ∈ AdmissionSet, cl ∈ CleanupOutcomeSet, cv ∈ CleanupVerdictSet,
      v ∈ VerdictSet, o01 ∈ BOOLEAN :
      ¬ ReportValid(Report(a, EmptyFn, cl, cv, v), o01)

FailDominance ==
  FailSet(oc) ≠ {} ⇒
    ∧ Step7Literal(oc, admission) = "FAIL"
    ∧ Step7D7A2(oc, admission) = "FAIL"
    ∧ (admission ≠ "ADMITTED" ⇒ S110(oc, admission) = "FAIL")

NoPassOutsideAdmitted ==
  admission ≠ "ADMITTED" ⇒
    ∧ Step7Literal(oc, admission) ≠ "PASS"
    ∧ Step7D7A2(oc, admission) ≠ "PASS"
    ∧ S110(oc, admission) ≠ "PASS"
    ∧ ∀ cl ∈ CleanupOutcomeSet, cv ∈ CleanupVerdictSet,
        v ∈ VerdictSet, o01 ∈ BOOLEAN :
        ¬ ReportValid(Report(admission, oc, cl, cv, v), o01) ∨ v ≠ "PASS"

\* Mid-verification mutation is an abort: every check FAIL, cleanup FAIL,
\* every aggregate FAIL.  It is not an admission classification.
MutationAbort ==
  admission = MutationScenario ⇒
    ∧ ∀ c ∈ ExecCheckSet : At(oc, c) = "FAIL"
    ∧ OutcomeDomain(admission, CleanupCheck) = {"FAIL"}
    ∧ Step7Literal(oc, admission) = "FAIL"
    ∧ Step7D7A2(oc, admission) = "FAIL"
    ∧ S110(oc, admission) = "FAIL"
    ∧ CleanupMap("FAIL") = "failed"

\* D7-A2 can only PASS a complete admitted inventory whose non-PASS outcome,
\* if any, is the O-01 N/A on output-digest/1.
D7A2PassShape ==
  Step7D7A2(oc, admission) = "PASS" ⇒
    ∧ admission = "ADMITTED"
    ∧ ExecScope(oc) = ExecCheckSet
    ∧ At(oc, "output-digest/1") ∈ {"PASS", "NOT_APPLICABLE"}
    ∧ ∀ c ∈ ExecCheckSet : c = "output-digest/1" ∨ At(oc, c) = "PASS"

\* Where the overlay differs from the literal rule it is exactly W1-O01, and
\* the check-level outcome is still NOT_APPLICABLE.
D7A2NeutralityScope ==
  Step7D7A2(oc, admission) ≠ Step7Literal(oc, admission) ⇒
    ∧ admission = "ADMITTED"
    ∧ Step7Literal(oc, admission) = "UNDEFINED"
    ∧ Step7D7A2(oc, admission) = "PASS"
    ∧ At(oc, "output-digest/1") = "NOT_APPLICABLE"
    ∧ ∀ c ∈ ExecCheckSet : c = "output-digest/1" ∨ At(oc, c) = "PASS"

\* The literal no-branch class contains no other state.
LiteralUndefinedShape ==
  Step7Literal(oc, admission) = "UNDEFINED" ⇒
    ∧ admission = "ADMITTED"
    ∧ At(oc, "output-digest/1") = "NOT_APPLICABLE"
    ∧ ∀ c ∈ ExecCheckSet : c = "output-digest/1" ∨ At(oc, c) = "PASS"

\* N/A is confined to output-digest/1 and D8-B2 does not generalize.
D8B2Confined ==
  ∧ NaSet(oc) ⊆ {"output-digest/1"}
  ∧ (admission = "ADMISSION_FAIL" ⇒
       ∧ At(oc, "output-limit/1") = "FAIL"
       ∧ At(oc, "capabilities/1") = "FAIL"
       ∧ OutcomeDomain(admission, CleanupCheck) = {"FAIL"})

\* cleanup/1 never enters execution aggregation.
WithCleanup(f, cl) == Append(f, cl)
CleanupSeparation ==
  ∀ cl ∈ OutcomeDomain(admission, CleanupCheck) :
    ∧ Step7Literal(oc, admission) = Step7Literal(WithCleanup(oc, cl), admission)
    ∧ Step7D7A2(oc, admission) = Step7D7A2(WithCleanup(oc, cl), admission)
    ∧ S110(oc, admission) = S110(WithCleanup(oc, cl), admission)
    ∧ CleanupMap(cl) ∈ CleanupVerdictSet

\* Nothing the boundary accepts can carry an invalid or undefined verdict.
SerializationSound ==
  ∀ cl ∈ CleanupOutcomeSet, cv ∈ CleanupVerdictSet,
    v ∈ VerdictSet, o01 ∈ BOOLEAN :
    LET r == Report(admission, oc, cl, cv, v)
    IN ReportValid(r, o01) ⇒
         ∧ Step7(oc, admission) ∈ VerdictSet
         ∧ v = Step7(oc, admission)
         ∧ (v = "PASS" ⇒ admission = "ADMITTED")
         ∧ (cv = "confirmed" ⇒ admission = "ADMITTED")
         ∧ (OD(r) = "NOT_APPLICABLE" ⇒ o01)

\* N/A output-digest/1 without established O-01 is never accepted.
NARequiresO01 ==
  ∀ cl ∈ CleanupOutcomeSet, cv ∈ CleanupVerdictSet, v ∈ VerdictSet :
    LET r == Report(admission, oc, cl, cv, v)
    IN ¬ ReportValid(r, FALSE) ∨ OD(r) ≠ "NOT_APPLICABLE"

\* An N/A on any other check is invalid inventory regardless of the aggregate
\* (a superset of N/A checks stays invalid: each is checked in turn).
InvalidNAFamily ==
  { [i ∈ 1..Len(ExecChecks) |-> IF i = k THEN "NOT_APPLICABLE" ELSE "PASS"] :
      k ∈ (1..Len(ExecChecks)) \ {Index("output-digest/1")} }
InvalidNARejected ==
  ∀ f ∈ InvalidNAFamily, a ∈ AdmissionSet, cl ∈ CleanupOutcomeSet,
    cv ∈ CleanupVerdictSet, v ∈ VerdictSet, o01 ∈ BOOLEAN :
    ¬ ReportValid(Report(a, f, cl, cv, v), o01)

\* §11.0 and step 7 agree wherever §11.0 defines an aggregate.
S110Agrees ==
  admission ≠ "ADMITTED" ⇒ S110(oc, admission) = Step7Literal(oc, admission)

\* The property deliberately falsified by the literal configuration.
VerdictDefined == Step7(oc, admission) ∈ VerdictSet

\* Under literal semantics, no serialized verdict is valid at W1-O01.
W1O01LiteralRejected ==
  ∀ cl ∈ CleanupOutcomeSet, cv ∈ CleanupVerdictSet,
    v ∈ VerdictSet, o01 ∈ BOOLEAN :
    W1O01(oc, admission) ⇒ ¬ ReportValid(Report(admission, oc, cl, cv, v), o01)

\* Under D7-A2, W1-O01 with established O-01 and PASS cleanup serializes PASS.
W1O01D7A2Report ==
  ∀ o01 ∈ BOOLEAN :
    W1O01(oc, admission) ∧ o01 = TRUE ⇒
      ReportValid(Report(admission, oc, "PASS", "confirmed", "PASS"), o01)

\* ---------------------------------------------------------------------------
\* Named G7 witnesses CP-01 .. CP-10 (vectors from docs/g7-audit-report.md §5)
\* ---------------------------------------------------------------------------

CP01 == <<"PASS", "PASS", "PASS", "PASS", "PASS", "PASS", "PASS", "PASS",
          "NOT_APPLICABLE", "PASS", "PASS">>
CP02 == <<"PASS", "PASS", "PASS", "PASS", "PASS", "PASS", "PASS", "FAIL",
          "NOT_APPLICABLE", "PASS", "PASS">>
CP03 == <<"PASS", "PASS", "PASS", "PASS", "PASS", "PASS", "PASS", "PASS",
          "NOT_APPLICABLE", "INCOMPLETE", "INCOMPLETE">>
CP04 == <<"PASS", "PASS", "PASS", "PASS", "PASS", "PASS", "PASS", "PASS",
          "NOT_APPLICABLE", "FAIL", "FAIL">>
CP05 == <<"PASS", "PASS", "PASS", "PASS", "PASS", "PASS", "PASS", "PASS",
          "INCOMPLETE", "INCOMPLETE", "INCOMPLETE">>
CP06 == CP05
CP07 == <<"PASS", "PASS", "PASS", "PASS", "PASS", "PASS", "PASS", "PASS",
          "PASS", "FAIL", "FAIL">>
CP08 == <<"PASS", "PASS", "PASS", "PASS", "PASS", "PASS", "PASS", "FAIL",
          "NOT_APPLICABLE", "INCOMPLETE", "INCOMPLETE">>
CP09 == CP03            \* same execution state; cleanup/1 = FAIL is separate
CP10 == <<>>           \* empty inventory

\* The L1/L2/L3 values recorded for the existing Python witnesses.
CPAgreement ==
  ∧ Step7Literal(CP01, "ADMITTED") = "UNDEFINED"
  ∧ S110(CP01, "ADMITTED") = "NOT_DEFINED"
  ∧ Step7D7A2(CP01, "ADMITTED") = "PASS"
  ∧ Step7Literal(CP02, "ADMITTED") = "FAIL"
  ∧ Step7D7A2(CP02, "ADMITTED") = "FAIL"
  ∧ Step7Literal(CP03, "ADMISSION_INCOMPLETE") = "INCOMPLETE"
  ∧ S110(CP03, "ADMISSION_INCOMPLETE") = "INCOMPLETE"
  ∧ Step7D7A2(CP03, "ADMISSION_INCOMPLETE") = "INCOMPLETE"
  ∧ Step7Literal(CP04, "ADMISSION_FAIL") = "FAIL"
  ∧ S110(CP04, "ADMISSION_FAIL") = "FAIL"
  ∧ Step7D7A2(CP04, "ADMISSION_FAIL") = "FAIL"
  ∧ Step7Literal(CP05, "ADMISSION_INCOMPLETE") = "INCOMPLETE"
  ∧ Step7Literal(CP06, "ADMISSION_INCOMPLETE") = "INCOMPLETE"
  ∧ Step7Literal(CP07, "ADMISSION_FAIL") = "FAIL"
  ∧ S110(CP07, "ADMISSION_FAIL") = "FAIL"
  ∧ Step7Literal(CP08, "ADMISSION_INCOMPLETE") = "FAIL"
  ∧ S110(CP08, "ADMISSION_INCOMPLETE") = "FAIL"
  ∧ Step7D7A2(CP08, "ADMISSION_INCOMPLETE") = "FAIL"
  ∧ Step7Literal(CP09, "ADMISSION_INCOMPLETE") = "INCOMPLETE"
  ∧ CleanupMap("FAIL") = "failed"
  ∧ Step7Literal(CP10, "ADMITTED") = "PASS"
  ∧ S110(CP10, "ADMITTED") = "NOT_DEFINED"
  ∧ Step7D7A2(CP10, "ADMITTED") = "UNDEFINED"

\* ---------------------------------------------------------------------------
\* Invariant bundles selected by each TLC configuration
\* ---------------------------------------------------------------------------

SafetyCore ==
  ∧ InventoryExact
  ∧ NoVacuousPass
  ∧ FailDominance
  ∧ NoPassOutsideAdmitted
  ∧ MutationAbort
  ∧ D7A2PassShape
  ∧ D7A2NeutralityScope
  ∧ LiteralUndefinedShape
  ∧ D8B2Confined
  ∧ CleanupSeparation
  ∧ SerializationSound
  ∧ NARequiresO01
  ∧ InvalidNARejected
  ∧ S110Agrees
  ∧ CPAgreement

LiteralInvariants ==
  ∧ SafetyCore
  ∧ W1O01LiteralRejected

D7A2Invariants ==
  ∧ SafetyCore
  ∧ VerdictDefined
  ∧ W1O01D7A2Report

=============================================================================
