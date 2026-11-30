// 病態そのものの経過（Phase 4B）。純粋関数。肺損傷とは別に、時間の関数として決まる。
// course = { resolveShare, resolveTauHours }：
//   非リクルート区画のうち resolveShare の割合が、時定数 resolveTauHours 時間で、リクルート可能区画に変わっていく
//   （浸潤が引いて、開けば換気できる肺になる）。値は仮のもの（docs/PHASE4.md 8 の M）

// 時刻 tSec までに変わった割合（非リクルート区画に対して）
export function resolvedFraction(course, tSec) {
  if (!course || !(course.resolveShare > 0)) return 0;
  return course.resolveShare * (1 - Math.exp(-(tSec / 3600) / course.resolveTauHours));
}
