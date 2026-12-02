package main

import (
	"embed"
	"io/fs"
	"log"

	"github.com/wailsapp/wails/v2"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/assetserver"
	"github.com/wailsapp/wails/v2/pkg/options/windows"
)

// 前端构建产物（npm run build 输出到 dist/）直接内嵌进 exe，运行时无需任何外部文件。
//
//go:embed all:dist
var embeddedAssets embed.FS

func main() {
	// 资源服务根目录指向 dist，这样 /index.html、/assets/* 可被直接访问。
	assets, err := fs.Sub(embeddedAssets, "dist")
	if err != nil {
		log.Fatalf("加载内嵌前端资源失败: %v", err)
	}

	err = wails.Run(&options.App{
		Title:            "和弦查找器",
		Width:            1440,
		Height:           960,
		MinWidth:         1000,
		MinHeight:        680,
		WindowStartState: options.Maximised,
		AssetServer: &assetserver.Options{
			Assets: assets,
		},
		BackgroundColour: &options.RGBA{R: 13, G: 15, B: 19, A: 1},
		// 重复点击 exe 时复用已有窗口，避免开出多个实例
		SingleInstanceLock: &options.SingleInstanceLock{
			UniqueId: "chord-finder-desktop-6f3c1a",
		},
		Windows: &windows.Options{
			Theme:                windows.Dark,
			IsZoomControlEnabled: true,
			ZoomFactor:           1.0,
			// 禁用右键菜单中的部分调试入口由生产构建自动处理
			DisableWindowIcon: false,
		},
		Debug: options.Debug{
			OpenInspectorOnStartup: false,
		},
	})
	if err != nil {
		log.Fatalf("应用启动失败: %v", err)
	}
}
