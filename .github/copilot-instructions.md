These are the guidelines for javascript, ignore for other languages.

When generating javascript code, use the following guidelines:

All strings should use backticks ` if possible.
Prefer string interpolation to joins.
Prefer snake_case for variables.

Use a single line break when using if else. For example:

if (something) {
    ....
}
else if (something) {
    ...
}
else {

}

Also use that bracket style for those blocks and functions.

Use () => function format if possible.

Add new functions to the App object, like:

App.myfunc = () => {
    ...
}

Add parenthesis to compound operations for example: if ((a + 3) > (b - 4)) {...}

Don't use semicolons unless strictly necesary.

Use 2 spaces for indentation.

Don't use spaces between one-line objects like { .... } For example:

{a: 1, b: 2} instead of { a: 1, b: 2 }

Space out blocks of code in logical groups. For example:

let a = 4
let b = 5
let c = 9

if () {
    ...
}

for (let item of items) {
    ....
}

let d = 8
let f = 12

----

Don't use const unless top level variables that use all caps.

For example don't do:

const radius = 45

Instead do:

let radius = 45

Use const like:

const path = require(`path`)

or

const JUMP_DELAY = 1200

---

For time integers use multiplication, for example:

let delay = 50 * 1000  (50 seconds)

Instead of:

let delay = 50000

---

If multiline statements, separate them as blocks with linebreaks, for example:

let a = 1

let b = [
    1,
    2,
    3,
]

let c = 3
let d = 4

---

Use trailing commas if possible on all sorts of lists.

---

Avoid inline ifs, for example:

Not this: if (something) {do}

Instead:

if (something) {
    do
}


---

If arrays are long enough, split them into linebreaks instead of a long line.

---

For python:

Don't add _ to the start of function names.

Don't do def _some_func

or self._some_func

Don't do that to parameters as well.

---

Terminal guidelines:

When issuing terminal commands consider that I use the fish shell, not bash, and some commands won't be compatible due to syntax differences, so adapt them for fish, or run them with bash directly.

Avoid doing tests when asked to edit code, I don't want to run terminal commands or make tests files.

Do not run any sort of destructive command like `kill` or `pkill` or `rm`.