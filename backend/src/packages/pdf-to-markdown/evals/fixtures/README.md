# Synthetic pagination regression

`two-page-resume.pdf` contains only invented resume content for Alex Example.
Both actual PDF pages have substantive body text and a bottom footer:
`Alex Example | 1 / 2` and `Alex Example | 2 / 2`.
The name also appears legitimately in the first-page heading.

The static PDF uses Helvetica and uncompressed text streams; no generator runs
during evaluation. Assertions require the name and body from both pages while
rejecting either page counter, including whitespace and Markdown emphasis escapes.
No model judge is used. A failure with footer text signals a conversion regression.

# Synthetic role-header rows

`right-aligned-dates-resume.pdf` contains only invented content for Jordan Sample
at three invented companies. Each role header has the company on the left and the
dates right-aligned on the same visual row, with the title on the row below,
the two-column layout that made conversions split one row into a company
heading, a date line and a title line.

The static PDF uses Helvetica and uncompressed text streams; no generator runs
during evaluation. Assertions require every role as one
`### Company — Title | Dates` heading and reject a date line directly under a heading.
