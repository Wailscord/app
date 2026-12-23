//go:build !darwin || ios || !cgo || server

package app

func (c *Core) requestCallAttention() func() {
	c.flash(true)
	return func() { c.flash(false) }
}
