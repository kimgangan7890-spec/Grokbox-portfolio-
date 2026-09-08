/**
 * 최소 복소수 연산 라이브러리.
 * AC 회로의 페이저(phasor) 계산에 사용한다.
 * 외부 의존성 없이 브라우저 내장 솔버에서 쓰기 위한 것.
 */
export class Complex {
  constructor(
    public re: number,
    public im: number = 0,
  ) {}

  static readonly ZERO = new Complex(0, 0);
  static readonly ONE = new Complex(1, 0);

  static of(re: number, im = 0): Complex {
    return new Complex(re, im);
  }

  /** 크기(mag)와 위상(라디안)으로 복소수 생성 */
  static polar(mag: number, angleRad: number): Complex {
    return new Complex(mag * Math.cos(angleRad), mag * Math.sin(angleRad));
  }

  add(o: Complex): Complex {
    return new Complex(this.re + o.re, this.im + o.im);
  }

  sub(o: Complex): Complex {
    return new Complex(this.re - o.re, this.im - o.im);
  }

  mul(o: Complex): Complex {
    return new Complex(
      this.re * o.re - this.im * o.im,
      this.re * o.im + this.im * o.re,
    );
  }

  div(o: Complex): Complex {
    const d = o.re * o.re + o.im * o.im;
    if (d === 0) return new Complex(Infinity, Infinity);
    return new Complex(
      (this.re * o.re + this.im * o.im) / d,
      (this.im * o.re - this.re * o.im) / d,
    );
  }

  scale(k: number): Complex {
    return new Complex(this.re * k, this.im * k);
  }

  neg(): Complex {
    return new Complex(-this.re, -this.im);
  }

  conj(): Complex {
    return new Complex(this.re, -this.im);
  }

  /** 역수 1/z */
  inv(): Complex {
    return Complex.ONE.div(this);
  }

  get mag(): number {
    return Math.hypot(this.re, this.im);
  }

  /** 위상(라디안), -π..π */
  get phase(): number {
    return Math.atan2(this.im, this.re);
  }

  /** 위상(도) */
  get phaseDeg(): number {
    return (this.phase * 180) / Math.PI;
  }

  isFinite(): boolean {
    return Number.isFinite(this.re) && Number.isFinite(this.im);
  }

  /** "1.23 ∠ -45.0°" 형식 문자열 */
  toPolarString(digits = 3): string {
    return `${this.mag.toPrecision(digits)} ∠ ${this.phaseDeg.toFixed(1)}°`;
  }
}

/** 허수 단위 j */
export const J = new Complex(0, 1);
