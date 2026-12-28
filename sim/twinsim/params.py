"""The numbers a model reads: params.json (format twinsim-params v1, see sim/FORMAT.md).

params.json is written by plain code (agent/sim/params.mjs) from the line's line.json and its
stations' approved specs. A model never types a number of its own: every time, capacity, rate and
size comes from here, so a what-if or the optimizer changes params.json, never model.py.

    params = Params.load('params.json', seed=7)
    params.stations                 the stations in line order (dicts, see FORMAT.md)
    params.station('toy-car-line-drill')
    params.belts                    the belts between the stations, in line order
    params.belt_between(a, b)       the belt from station a to station b
    params.run_size, params.horizon, params.options
    params.shift                    True in shift mode (options.shift): the run lasts one shift
    params.calendar                 the shift calendar (twinsim.shift.Calendar): breaks, windows
    params.operations, params.economics   the shift settings and money rates, defaults filled in
    params.rng('toy-car-line-drill/times')   a random stream of its own, the same for a seed
    params.sample(phase, rng)       one duration of a phase (fixed, triangular, uniform)
    params.expovariate(mean, rng)   one time between failures or one repair
    params.first_failure(mtbf, rng) the working time before a machine's first failure
    params.mode                     'seeds' (random, the same for a seed) or 'deterministic'

Two modes (options.mode; sim/KPIS.md, "Two ways to run"). With 'seeds' the three draws above are
random. With 'deterministic' they are the averages, so a shift is worked out exactly once and is the
same for every seed: a phase takes the mean of its distribution, a machine fails every `mtbf`
working seconds (first after half of it), a repair takes `mttr`. A document that names no mode means
'seeds', as every params.json did before the modes existed; the app asks for 'deterministic'.
"""
import copy
import hashlib
import json
import random

from .shift import Calendar, CalendarError, operations_of

FORMAT = 'twinsim-params'
FORMAT_VERSION = 1
PHASES = ('intake', 'work', 'output')
DISTRIBUTIONS = ('fixed', 'triangular', 'uniform')
MODES = ('deterministic', 'seeds')
DEFAULT_OPTIONS = {'variability': True, 'breakdowns': True, 'scrap': True, 'mode': 'seeds'}
DEFAULT_ECONOMICS = {
    'currency': 'EUR', 'marginPerUnit': 5, 'scrapCostPerUnit': 2, 'downtimeCostPerHour': 200, 'runningCostPerHour': 0,
    'investments': [], 'assumed': True,
}


class ParamsError(ValueError):
    """params.json is not a twinsim-params v1 document a model can run on."""


def mean_time(phase):
    """The mean of a phase's distribution: triangular (min + typical + max) / 3, uniform the middle."""
    if phase['distribution'] == 'triangular':
        return (phase['min'] + phase['typical'] + phase['max']) / 3
    if phase['distribution'] == 'uniform':
        return (phase['min'] + phase['max']) / 2
    return float(phase['typical'])


def canonical(data):
    """The JSON text used for hashes: keys sorted, no spaces, so equal data gives an equal hash."""
    return json.dumps(data, sort_keys=True, separators=(',', ':'), ensure_ascii=False)


def sha256(text):
    return hashlib.sha256(text.encode('utf-8')).hexdigest()


def set_pointer(data, pointer, value):
    """Sets the value at a JSON pointer ('/stations/1/phases/work/max'); the path must exist."""
    if not pointer.startswith('/'):
        raise ParamsError(f"'{pointer}' is not a JSON pointer (it must start with /)")
    keys = [key.replace('~1', '/').replace('~0', '~') for key in pointer[1:].split('/')]
    node = data
    for key in keys[:-1]:
        node = node[int(key)] if isinstance(node, list) else node[key]
    last = keys[-1]
    if isinstance(node, list):
        node[int(last)] = value
    elif last in node:
        node[last] = value
    else:
        raise ParamsError(f"'{pointer}' names nothing in params.json")


class Params:
    """params.json, checked, with a seed for its random streams."""

    def __init__(self, data, seed=0):
        self.data = data
        self.seed = int(seed)
        self._check()
        self.options = {**DEFAULT_OPTIONS, **data.get('options', {})}
        self.mode = self.options['mode']
        if self.mode not in MODES:
            raise ParamsError(f"options.mode must be one of {', '.join(MODES)}, not '{self.mode}'")
        self.deterministic = self.mode == 'deterministic'
        self.shift = bool(self.options.get('shift'))
        self.operations = operations_of(data)
        self.economics = {**DEFAULT_ECONOMICS, **(data.get('economics') or {})}
        try:
            self._calendar = Calendar(self.operations)
        except CalendarError as error:
            raise ParamsError(str(error)) from error
        self.hash = sha256(canonical(data))

    @classmethod
    def load(cls, path, seed=0, overrides=None, options=None):
        """Reads params.json. overrides: {json pointer: value}; options: {'variability': False, ...}."""
        with open(path, encoding='utf-8') as handle:
            data = json.load(handle)
        return cls.from_data(data, seed=seed, overrides=overrides, options=options)

    @classmethod
    def from_data(cls, data, seed=0, overrides=None, options=None):
        data = copy.deepcopy(data)
        for pointer, value in (overrides or {}).items():
            set_pointer(data, pointer, value)
        if options:
            data['options'] = {**DEFAULT_OPTIONS, **data.get('options', {}), **options}
            if data['options']['mode'] == DEFAULT_OPTIONS['mode']:
                del data['options']['mode']  # said or not, it is the same run: it keeps the same hash
        return cls(data, seed=seed)

    def _check(self):
        data = self.data
        if data.get('format') != FORMAT or data.get('formatVersion') != FORMAT_VERSION:
            raise ParamsError(f'expected format {FORMAT} v{FORMAT_VERSION}')
        stations = data.get('stations') or []
        if not stations:
            raise ParamsError('a line needs at least one station')
        ids = [station['id'] for station in stations]
        if len(set(ids)) != len(ids):
            raise ParamsError('station ids must be unique')
        for station in stations:
            if not isinstance(station.get('packs', 1), int) or station.get('packs', 1) < 1:
                raise ParamsError(f"{station['id']}: packs must be a whole number from 1")
            for name, phase in station.get('phases', {}).items():
                where = f"{station['id']} {name}"
                if name not in PHASES:
                    raise ParamsError(f"{where}: unknown phase (one of {', '.join(PHASES)})")
                if phase.get('distribution') not in DISTRIBUTIONS:
                    raise ParamsError(f"{where}: unknown distribution '{phase.get('distribution')}'")
                if not phase['min'] <= phase['typical'] <= phase['max']:
                    raise ParamsError(f'{where}: needs min <= typical <= max')
                if phase['resource'] not in station.get('resources', {}):
                    raise ParamsError(f"{where}: no resource '{phase['resource']}'")
            for breakdown in station.get('breakdowns', []):
                if breakdown['resource'] not in station.get('resources', {}):
                    raise ParamsError(f"{station['id']} breakdown '{breakdown['name']}': no resource '{breakdown['resource']}'")
                if breakdown.get('inBreak') and not breakdown.get('planned'):
                    raise ParamsError(f"{station['id']} breakdown '{breakdown['name']}': only a planned stop can be done in a break")
        for belt in data.get('belts', []):
            if belt['from'] not in ids or belt['to'] not in ids:
                raise ParamsError(f"belt {belt['id']} joins a station that is not in the line")
        if int(data.get('runSize', 0)) < 1:
            raise ParamsError('runSize must be at least 1')

    # ---- what a model reads --------------------------------------------------------------------

    @property
    def line(self):
        return self.data['line']

    @property
    def name(self):
        return self.data.get('name', self.data['line'])

    @property
    def run_size(self):
        return int(self.data['runSize'])

    @property
    def horizon(self):
        """When the run stops: the shift's end in shift mode, else params.json's horizon."""
        return self._calendar.end if self.shift else float(self.data['horizon'])

    @property
    def calendar(self):
        return self._calendar

    @property
    def stations(self):
        return self.data['stations']

    @property
    def belts(self):
        return self.data.get('belts', [])

    def station(self, station_id):
        for station in self.stations:
            if station['id'] == station_id:
                return station
        raise KeyError(f"no station '{station_id}' in params.json")

    def belt(self, belt_id):
        for belt in self.belts:
            if belt['id'] == belt_id:
                return belt
        raise KeyError(f"no belt '{belt_id}' in params.json")

    def belt_between(self, from_id, to_id):
        for belt in self.belts:
            if belt['from'] == from_id and belt['to'] == to_id:
                return belt
        raise KeyError(f"no belt from '{from_id}' to '{to_id}' in params.json")

    def rng(self, name):
        """A random stream of its own for `name`: the same numbers for the same seed and name,
        whatever else the model draws (common random numbers across scenarios)."""
        digest = hashlib.sha256(f'{self.seed}:{name}'.encode('utf-8')).digest()
        return random.Random(int.from_bytes(digest[:8], 'big'))

    def sample(self, phase, rng):
        """One duration of a phase. Without variability every phase takes its typical time; in
        deterministic mode the mean of its distribution."""
        if not self.options['variability'] or phase['distribution'] == 'fixed':
            return float(phase['typical'])
        if self.deterministic:
            return mean_time(phase)
        if phase['distribution'] == 'triangular':
            return rng.triangular(phase['min'], phase['max'], phase['typical'])
        return rng.uniform(phase['min'], phase['max'])

    def expovariate(self, mean, rng):
        """An exponential draw with the given mean (breakdowns: time between failures, repair time);
        in deterministic mode the mean itself."""
        return float(mean) if self.deterministic else rng.expovariate(1.0 / mean)

    def first_failure(self, mtbf, rng):
        """The working seconds before the first failure of a shift. In deterministic mode half the
        MTBF: a shift starts, on average, midway between two failures, and a cause rarer than once a
        shift still shows up when half its MTBF fits in one."""
        return float(mtbf) / 2 if self.deterministic else self.expovariate(mtbf, rng)
