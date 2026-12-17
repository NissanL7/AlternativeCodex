// useRunState — React binding for the transient runner state.

import { useEffect, useState } from 'react';
import { getRun, subscribeRun } from '../store/runner';

export function useRunState() {
  const [, force] = useState(0);
  useEffect(() => subscribeRun(() => force((n) => n + 1)), []);
  return getRun();
}
