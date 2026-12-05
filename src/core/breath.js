// One breath clock for the whole page. Everything that "breathes" reads breath.v (0 = out, 1 = in).
//   auto : resting rhythm at breath.rr breaths per minute (inhale 40% of the cycle, exhale 60%)
//   hold : the visitor holds the button, so we breathe in deep and wait
//   guide: the 4-4-4 exercise in the ISPA section (in 4 s, hold 4 s, out 4 s)

const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
const clamp01 = (t) => Math.min(1, Math.max(0, t));

export const breath = {
  v: 0,
  phase: 'in',
  rr: 12,
  targetRR: 12,
  mode: 'auto',
  jitter: 0, // 0..1, uneven breathing in the haze scene
  guideStep: 0, // 0 in, 1 hold, 2 out (guide mode)
  guideLeft: 4,
  _t: 0,
  _from: 0,
  _noise: 0,

  hold(on) {
    if (on && this.mode !== 'hold') {
      this.mode = 'hold';
      this._from = this.v;
      this._t = 0;
    } else if (!on && this.mode === 'hold') {
      this.mode = 'auto';
      this.phase = 'out';
      this._from = this.v;
      this._t = 0;
    }
  },

  guide(on) {
    this.mode = on ? 'guide' : 'auto';
    this._t = 0;
    this._from = this.v;
    this.guideStep = 0;
    this.phase = on ? 'in' : 'out';
  },

  update(dt) {
    this.rr += (this.targetRR - this.rr) * Math.min(1, dt * 0.8);
    this._t += dt;

    if (this.mode === 'hold') {
      const k = easeInOut(clamp01(this._t / 2.4));
      this.v = this._from + (1 - this._from) * k;
      this.phase = k >= 1 ? 'hold' : 'in';
      return this;
    }

    if (this.mode === 'guide') {
      const seg = 4;
      if (this._t >= seg) {
        this._t -= seg;
        this.guideStep = (this.guideStep + 1) % 3;
        this._from = this.v;
      }
      const k = easeInOut(clamp01(this._t / seg));
      if (this.guideStep === 0) this.v = this._from + (1 - this._from) * k;
      else if (this.guideStep === 1) this.v = 1;
      else this.v = this._from * (1 - k);
      this.phase = ['in', 'hold', 'out'][this.guideStep];
      this.guideLeft = Math.max(1, Math.ceil(seg - this._t));
      return this;
    }

    const cycle = 60 / this.rr;
    const dIn = cycle * 0.4;
    const dOut = cycle * 0.6;
    if (this.phase === 'in' || this.phase === 'hold') {
      this.phase = 'in';
      const k = easeInOut(clamp01(this._t / dIn));
      this.v = this._from + (1 - this._from) * k;
      if (this._t >= dIn) {
        this.phase = 'out';
        this._t = 0;
        this._from = this.v;
      }
    } else {
      const k = easeInOut(clamp01(this._t / dOut));
      this.v = this._from * (1 - k);
      if (this._t >= dOut) {
        this.phase = 'in';
        this._t = 0;
        this._from = this.v;
      }
    }
    if (this.jitter > 0.01) {
      // short catches in the breath, like coughing in smoke
      this._noise += dt * 9;
      const catchUp = Math.max(0, Math.sin(this._noise) * Math.sin(this._noise * 0.37 + 1.3));
      this.v = clamp01(this.v - catchUp * 0.22 * this.jitter);
    }
    return this;
  },
};
