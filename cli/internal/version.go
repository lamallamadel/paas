package internal

import (
	"fmt"
	"runtime"
)

func PrintVersion(version, commit string) {
	fmt.Printf("paas %s (%s/%s, go %s, commit %s)\n",
		version, runtime.GOOS, runtime.GOARCH, runtime.Version(), commit)
}
