package main

import "testing"

func TestWindowDPI(t *testing.T) {
	for _, tc := range []struct {
		dpi                                uint32
		width, height, minWidth, minHeight int
	}{
		{96, 1280, 860, 400, 300},
		{120, 1600, 1075, 500, 375},
		{144, 1920, 1290, 600, 450},
		{168, 2240, 1505, 700, 525},
		{192, 2560, 1720, 800, 600},
		{240, 3200, 2150, 1000, 750},
		{288, 3840, 2580, 1200, 900},
	} {
		work := windowRect{Right: 7680, Bottom: 4320}
		w, h := fitWindowSize(initialWidth, initialHeight, tc.dpi, work)
		mw, mh := fitWindowSize(minimumWidth, minimumHeight, tc.dpi, work)
		if w != tc.width || h != tc.height || mw != tc.minWidth || mh != tc.minHeight {
			t.Fatalf("DPI %d: got %dx%d, min %dx%d", tc.dpi, w, h, mw, mh)
		}
	}
	if scaleDIP(7, 0) != 7 || scaleDIP(1, 144) != 2 {
		t.Fatal("DPI fallback or rounding")
	}
}

func TestWindowFitsWorkArea(t *testing.T) {
	for _, tc := range []struct {
		dpi        uint32
		work, want windowRect
	}{
		{192, windowRect{0, 0, 1920, 1040}, windowRect{0, 0, 1920, 1040}},
		{144, windowRect{-2560, 40, 0, 1440}, windowRect{-2240, 95, -320, 1385}},
		{96, windowRect{20, 30, 1940, 1070}, windowRect{340, 120, 1620, 980}},
		{288, windowRect{0, 0, 640, 480}, windowRect{0, 0, 640, 480}},
	} {
		if got := initialWindowRect(tc.dpi, tc.work); got != tc.want {
			t.Fatalf("got %+v want %+v", got, tc.want)
		}
		w, h := fitWindowSize(minimumWidth, minimumHeight, tc.dpi, tc.work)
		if w > tc.work.width() || h > tc.work.height() {
			t.Fatal("minimum exceeds work area")
		}
	}
}
