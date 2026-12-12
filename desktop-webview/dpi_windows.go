//go:build windows

package main

import (
	"errors"
	webview "github.com/jchv/go-webview2"
	"syscall"
	"unsafe"
)

const (
	wmDPIChanged    = 0x02e0
	wmGetMinMaxInfo = 0x0024
	wmNCDestroy     = 0x0082
	dpiSubclassID   = 2 // Independent of the optional tray subclass.
	swpNoZOrder     = 0x0004
	swpNoActivate   = 0x0010
)

type monitorInfo struct {
	Size          uint32
	Monitor, Work windowRect
	Flags         uint32
}

type minMaxInfo struct {
	Reserved, MaxSize, MaxPosition, MinTrackSize, MaxTrackSize point
}

var (
	getDPIForSystem      = user32.NewProc("GetDpiForSystem")
	getDPIForWindow      = user32.NewProc("GetDpiForWindow")
	monitorFromWindow    = user32.NewProc("MonitorFromWindow")
	getMonitorInfo       = user32.NewProc("GetMonitorInfoW")
	setWindowPos         = user32.NewProc("SetWindowPos")
	setWindowSubclass    = comctl32.NewProc("SetWindowSubclass")
	removeWindowSubclass = comctl32.NewProc("RemoveWindowSubclass")
	defSubclassProc      = comctl32.NewProc("DefSubclassProc")
	dpiSubclassProc      uintptr
)

func systemDPI() uint32 {
	if getDPIForSystem.Find() == nil {
		if dpi, _, _ := getDPIForSystem.Call(); dpi > 0 {
			return uint32(dpi)
		}
	}
	return baseDPI
}

func windowDPI(hwnd uintptr) uint32 {
	if getDPIForWindow.Find() == nil {
		if dpi, _, _ := getDPIForWindow.Call(hwnd); dpi > 0 {
			return uint32(dpi)
		}
	}
	return systemDPI()
}

func primaryWorkArea() windowRect {
	var r windowRect
	ok, _, _ := user32.NewProc("SystemParametersInfoW").Call(0x0030, 0, uintptr(unsafe.Pointer(&r)), 0) // SPI_GETWORKAREA
	if ok == 0 || r.width() <= 0 || r.height() <= 0 {
		width, _, _ := user32.NewProc("GetSystemMetrics").Call(0)
		height, _, _ := user32.NewProc("GetSystemMetrics").Call(1)
		r = windowRect{Right: int32(width), Bottom: int32(height)}
	}
	return r
}

func workAreaForWindow(hwnd uintptr) windowRect {
	monitor, _, _ := monitorFromWindow.Call(hwnd, 2) // MONITOR_DEFAULTTONEAREST
	info := monitorInfo{Size: uint32(unsafe.Sizeof(monitorInfo{}))}
	if monitor != 0 {
		if ok, _, _ := getMonitorInfo.Call(monitor, uintptr(unsafe.Pointer(&info))); ok != 0 {
			return info.Work
		}
	}
	return primaryWorkArea()
}

func placeWindow(hwnd uintptr, r windowRect) bool {
	if r.width() <= 0 || r.height() <= 0 {
		return false
	}
	ok, _, _ := setWindowPos.Call(hwnd, 0, uintptr(r.Left), uintptr(r.Top), uintptr(r.width()), uintptr(r.height()), swpNoZOrder|swpNoActivate)
	return ok != 0
}

// The manifest makes the process PerMonitorV2-aware before the first HWND is
// created. Let Windows choose the recommended rect on monitor scale changes;
// the dependency's existing WM_SIZE / WM_MOVE handlers update WebView2 bounds.
func dpiWndProc(hwnd, msg, wp, lp, id, ref uintptr) uintptr {
	switch msg {
	case wmDPIChanged:
		if lp != 0 {
			suggested := *(*windowRect)(unsafe.Pointer(lp))
			if placeWindow(hwnd, suggested) {
				return 0
			}
		}
	case wmGetMinMaxInfo:
		result, _, _ := defSubclassProc.Call(hwnd, msg, wp, lp)
		if lp != 0 {
			info := (*minMaxInfo)(unsafe.Pointer(lp))
			w, h := fitWindowSize(minimumWidth, minimumHeight, windowDPI(hwnd), workAreaForWindow(hwnd))
			info.MinTrackSize = point{X: int32(w), Y: int32(h)}
		}
		return result
	case wmNCDestroy:
		removeWindowSubclass.Call(hwnd, dpiSubclassProc, dpiSubclassID)
	}
	result, _, _ := defSubclassProc.Call(hwnd, msg, wp, lp)
	return result
}

func installDPI(w webview.WebView) error {
	hwnd := uintptr(w.Window())
	if dpiSubclassProc == 0 {
		dpiSubclassProc = syscall.NewCallback(dpiWndProc)
	}
	if ok, _, _ := setWindowSubclass.Call(hwnd, dpiSubclassProc, dpiSubclassID, 0); ok == 0 {
		return errors.New("无法安装高分屏窗口回调")
	}
	// Query the actual HWND after creation; the primary monitor DPI may have
	// changed since login or the initial placement may use a different monitor.
	initial := initialWindowRect(windowDPI(hwnd), workAreaForWindow(hwnd))
	if !placeWindow(hwnd, initial) {
		return errors.New("无法设置初始窗口大小")
	}
	return nil
}
