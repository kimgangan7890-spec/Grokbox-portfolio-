import { Complex } from './complex';

/**
 * 복소 선형연립방정식 A x = b 를 부분 피벗팅 가우스 소거법으로 푼다.
 * A: n×n 복소 행렬 (행 우선), b: 길이 n 복소 벡터.
 * 특이(singular) 행렬이면 null 반환.
 */
export function solveComplexLinearSystem(
  A: Complex[][],
  b: Complex[],
): Complex[] | null {
  const n = b.length;
  if (n === 0) return [];

  // 파괴적 연산을 피하려고 복사
  const M: Complex[][] = A.map((row) => row.slice());
  const x: Complex[] = b.slice();

  for (let col = 0; col < n; col++) {
    // 부분 피벗: 이 열에서 절댓값이 가장 큰 행을 찾는다
    let pivotRow = col;
    let pivotMag = M[col][col].mag;
    for (let r = col + 1; r < n; r++) {
      const m = M[r][col].mag;
      if (m > pivotMag) {
        pivotMag = m;
        pivotRow = r;
      }
    }
    if (pivotMag < 1e-14) {
      return null; // 특이 행렬 (떠 있는 노드 / 접지 누락 등)
    }
    if (pivotRow !== col) {
      [M[col], M[pivotRow]] = [M[pivotRow], M[col]];
      [x[col], x[pivotRow]] = [x[pivotRow], x[col]];
    }

    // 아래 행 소거
    const pivot = M[col][col];
    for (let r = col + 1; r < n; r++) {
      const factor = M[r][col].div(pivot);
      if (factor.re === 0 && factor.im === 0) continue;
      for (let c = col; c < n; c++) {
        M[r][c] = M[r][c].sub(factor.mul(M[col][c]));
      }
      x[r] = x[r].sub(factor.mul(x[col]));
    }
  }

  // 후진 대입
  const result: Complex[] = new Array(n).fill(Complex.ZERO);
  for (let row = n - 1; row >= 0; row--) {
    let sum = x[row];
    for (let c = row + 1; c < n; c++) {
      sum = sum.sub(M[row][c].mul(result[c]));
    }
    result[row] = sum.div(M[row][row]);
  }

  return result.every((z) => z.isFinite()) ? result : null;
}

/** n×n 영 복소행렬 */
export function zeroMatrix(n: number): Complex[][] {
  return Array.from({ length: n }, () =>
    Array.from({ length: n }, () => Complex.ZERO),
  );
}

/** 길이 n 영 복소벡터 */
export function zeroVector(n: number): Complex[] {
  return Array.from({ length: n }, () => Complex.ZERO);
}
