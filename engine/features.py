"""Measure a mono signal and estimate its beat and percussive transients."""

import numpy as np
from scipy import fft, ndimage, signal

from score import RATE, note

HOP = 220
SIZE = 1024
FPS = RATE / HOP


def spectrum(audio):
    """Bound temporary storage by processing overlapping frames in batches."""
    centered = np.pad(audio, (SIZE // 2, SIZE // 2))
    frames = np.lib.stride_tricks.sliding_window_view(centered, SIZE)[::HOP]
    window = signal.windows.hann(SIZE, sym=False).astype(np.float32)
    freq = fft.rfftfreq(SIZE, d=1 / RATE)
    output = np.zeros((len(frames), 5), np.float32)
    power = np.zeros_like(freq)
    amplitudes = np.zeros_like(freq)
    previous = np.zeros(len(freq), np.float32)
    for start in range(0, len(frames), 512):
        block = frames[start : start + 512]
        magnitude = np.abs(fft.rfft(block * window, axis=-1))
        amplitudes += magnitude.sum(axis=0)
        energy = magnitude ** 2
        power += energy.sum(axis=0)
        log_mag = np.log1p(10 * magnitude)
        rises = np.maximum(0, np.diff(log_mag, axis=0, prepend=previous[None, :]))
        previous = log_mag[-1]
        batch = output[start : start + len(block)]
        batch[:, 0] = np.mean(block ** 2, axis=1)
        batch[:, 1] = np.sum(rises, axis=1)
        batch[:, 2] = np.sum(energy[:, freq < 145], axis=1)
        batch[:, 3] = np.sum(energy[:, (freq >= 145) & (freq <= 4500)], axis=1)
        batch[:, 4] = np.sum(energy[:, freq > 4500], axis=1)
    total = max(power.sum(), 1e-12)
    measurements = {
        "lowEnergyRatio": round(float(power[freq < 200].sum() / total), 4),
        "highEnergyRatio": round(float(power[freq > 4000].sum() / total), 4),
        "spectralCentroidHz": round(float((amplitudes * freq).sum() / max(amplitudes.sum(), 1e-12)), 1),
    }
    return output, measurements


def tempo(flux):
    if len(flux) < 3 * FPS or flux.max() < 1e-5 or len(peaks(flux)) < 4:
        return None, 0
    # Zero padding a sustained chord introduces a large broadband transition at
    # each boundary. Keep these edges out of the pulse autocorrelation.
    flux = flux[3:-3]
    accents = np.maximum(0, flux - ndimage.uniform_filter1d(flux, 21))
    accents = ndimage.gaussian_filter1d(accents, 1.2)
    accents -= np.mean(accents)
    auto = signal.correlate(accents, accents, mode="full", method="fft")[len(flux) - 1 :]
    auto /= max(auto[0], 1e-10)
    # Prefer a steady pulse to isolated coincidences. Resolve octave ambiguity
    # conservatively with a soft, broad preference centred on 115 BPM.
    lag = np.arange(round(60 * FPS / 195), round(60 * FPS / 56))
    prior = np.exp(-0.5 * (np.log2(60 * FPS / lag / 115) / 0.95) ** 2)
    scores = (auto[lag] + 0.32 * auto[lag * 2]) * prior
    i = lag[scores.argmax()]
    if auto[i] < 0.14:
        return None, 0
    left, peak, right = auto[i - 1 : i + 2]
    denom = max(1e-6, 2 * peak - left - right)
    delta = np.clip((right - left) / (2 * denom), -0.5, 0.5)
    return round(float(60 * FPS / (i + delta)), 1), round(float(np.clip(peak, 0, 1)), 3)


def peaks(flux):
    smoothed = ndimage.gaussian_filter1d(flux, 0.8)
    local = ndimage.median_filter(smoothed, size=21)
    floor = max(1e-5, np.percentile(smoothed, 95) * 0.22, 0.02 * smoothed.max())
    hits, _ = signal.find_peaks(np.r_[0, smoothed, 0], height=np.r_[0, local * 1.4 + floor, 0],
                                distance=7, prominence=floor)
    return hits[hits <= len(flux) - 3] - 1


def percussion(table, duration, isolated):
    """Approximate GM kick, snare and hi-hat hits. Suppress sustained attacks."""
    bands = np.sqrt(table[:, 2:])
    level = np.percentile(bands.max(axis=1), 98)
    result = []
    for hit in peaks(table[:, 1]):
        # At this resolution, kick and cymbal envelopes have very different
        # duration. Look for energy changes in each band before classifying.
        attack = bands[hit : hit + 6].max(axis=0)
        before = bands[max(0, hit - 6) : hit].min(axis=0) if hit else 0
        after = bands[hit + 9 : hit + 15]
        if not len(after):
            continue
        gain = np.maximum(0, attack - before)
        if gain.max() < max(level * 0.06, 1e-4):
            continue
        index = int(np.argmax(gain))
        if gain[index] < attack[index] * 0.25:
            continue
        if not isolated and after.min(axis=0)[index] > 0.56 * attack[index]:
            continue
        if index == 1 and gain[2] < gain[1] * 0.055 and not isolated:
            continue
        start = hit / FPS
        length = min(0.065, duration - start)
        if length > 0.02:
            result.append(note(start, length, [36, 38, 42][index], (gain[index] / max(1e-4, level)) ** 0.6))
    return result


def describe(audio):
    duration = len(audio) / RATE
    table, features = spectrum(audio)
    bpm, confidence = tempo(table[:, 1])
    db = 10 * np.log10(np.maximum(table[:, 0], 1e-12))
    audible = db[db > max(-72, db.max() - 48)]
    spread = np.percentile(audible, 95) - np.percentile(audible, 10) if audible.size else 0
    envelope = np.array([np.max(np.abs(x)) for x in np.array_split(audio, 384)])
    envelope /= max(1e-7, envelope.max())
    features.update(
        rmsDb=round(float(10 * np.log10(max(1e-12, np.mean(audio ** 2)))), 2),
        dynamicRangeDb=round(float(spread), 2),
        beatConfidence=confidence,
        onsetRate=round(len(peaks(table[:, 1])) / duration, 2),
        waveform=[round(float(x), 3) for x in envelope],
    )
    return bpm, features, table
