import katex from 'katex';
import { useMemo } from 'react';

/**
 * LaTeX 수식 한 줄을 보기 좋게 그린다.
 * KaTeX 를 MathML 로만 출력해서 따로 웹 글꼴이 필요 없다 — PDF·이미지로 내보낼 때도 그대로 보인다.
 * (katex 의존성 추가 이유: 사진에서 옮긴 분수·근호 식을 손으로 그리기엔 경우가 너무 많음)
 */
export function MathFormula({ tex }: { tex: string }) {
  const html = useMemo(
    // \displaystyle: 분수를 크게, 인라인 출력: 왼쪽 정렬
    () => katex.renderToString(`\\displaystyle ${tex}`, { output: 'mathml', throwOnError: false, strict: 'ignore' }),
    [tex],
  );
  return <div className="math-formula" dangerouslySetInnerHTML={{ __html: html }} />;
}
