package main

const (
	baseDPI       = 96
	initialWidth  = 1280
	initialHeight = 860
	minimumWidth  = 400
	minimumHeight = 300
)

// All window dimensions are expressed as 96-DPI logical outer-window sizes.
// Native APIs receive physical pixels; no browser zoom compensation is needed.
func scaleDIP(value int, dpi uint32) int {
	if dpi == 0 {
		dpi = baseDPI
	}
	return int((int64(value)*int64(dpi) + baseDPI/2) / baseDPI)
}

type windowRect struct{ Left, Top, Right, Bottom int32 }

func (r windowRect) width() int  { return int(r.Right - r.Left) }
func (r windowRect) height() int { return int(r.Bottom - r.Top) }

func fitWindowSize(width, height int, dpi uint32, work windowRect) (int, int) {
	w, h := scaleDIP(width, dpi), scaleDIP(height, dpi)
	if work.width() > 0 {
		w = min(w, work.width())
	}
	if work.height() > 0 {
		h = min(h, work.height())
	}
	return w, h
}

func initialWindowRect(dpi uint32, work windowRect) windowRect {
	w, h := fitWindowSize(initialWidth, initialHeight, dpi, work)
	x, y := work.Left+int32((work.width()-w)/2), work.Top+int32((work.height()-h)/2)
	return windowRect{x, y, x + int32(w), y + int32(h)}
}
